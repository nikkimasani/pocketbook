// Pocketbook <-> Plaid relay. Stateless: keeps the Plaid keys (function secrets) off the browser.
// Stores and logs nothing. The per-bank access token lives only in the user's encrypted vault
// and is sent with each request.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const HOST = (Deno.env.get('PLAID_ENV') || 'production') === 'sandbox' ? 'https://sandbox.plaid.com' : 'https://production.plaid.com';

class Fail extends Error { code: string; status: number; constructor(code: string, msg: string, status = 400) { super(msg); this.code = code; this.status = status; } }

async function plaid(path: string, body: Record<string, unknown>) {
  const id = Deno.env.get('PLAID_CLIENT_ID'), secret = Deno.env.get('PLAID_SECRET');
  if (!id || !secret) throw new Fail('NOT_SET_UP', 'Plaid is not set up yet. Open First-time setup below.', 412);
  const r = await fetch(HOST + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'PLAID-CLIENT-ID': id, 'PLAID-SECRET': secret }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Fail(j.error_code || 'PLAID_ERROR', j.error_message || 'Plaid request failed.', 502);
  return j;
}

async function userId(req: Request): Promise<string> {
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer\s+\S+$/i.test(auth)) throw new Fail('AUTH','Not signed in.',401);
  const url=Deno.env.get('SUPABASE_URL'), key=Deno.env.get('SUPABASE_ANON_KEY');
  if(!url||!key)throw new Fail('AUTH_CONFIG','Authentication is not configured.',503);
  const response=await fetch(url+'/auth/v1/user',{headers:{Authorization:auth,apikey:key}});
  const user=await response.json().catch(()=>null);
  if(!response.ok||typeof user?.id!=='string'||user.is_anonymous===true)throw new Fail('AUTH','Not signed in.',401);
  return user.id;
}

const str = (v: unknown, max = 600) => (typeof v === 'string' && v.length > 0 && v.length <= max) ? v : null;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only.' }, 405);
  try {
    const uid = await userId(req);
    const b = await req.json().catch(() => ({}));

    if (b.action === 'link') {
      const redirect = str(b.redirect_uri, 300);
      if (redirect && (!/^https:\/\//.test(redirect) || redirect.includes('?') || redirect.includes('#'))) throw new Fail('BAD_REDIRECT', 'Bad redirect address.');
      const body: Record<string, unknown> = {
        client_name: 'Pocketbook', language: 'en', country_codes: ['US'], user: { client_user_id: uid },
        products: ['transactions'], required_if_supported_products: ['liabilities'], transactions: { days_requested: 365 },
      };
      if (redirect) body.redirect_uri = redirect;
      try {
        const j = await plaid('/link/token/create', body);
        return json({ link_token: j.link_token });
      } catch (e) {
        if (e instanceof Fail && /redirect/i.test(e.message)) throw new Fail(e.code, 'Add this exact address to Allowed redirect URIs in the Plaid dashboard (Developers, API): ' + redirect);
        throw e;
      }
    }

    if (b.action === 'exchange') {
      const pt = str(b.public_token, 200); if (!pt) throw new Fail('BAD_REQUEST', 'Missing token.');
      const j = await plaid('/item/public_token/exchange', { public_token: pt });
      return json({ access_token: j.access_token, item_id: j.item_id });
    }

    if (b.action === 'sync') {
      const at = str(b.access_token, 200); if (!at) throw new Fail('BAD_REQUEST', 'Missing access token.');
      let cursor = typeof b.cursor === 'string' ? b.cursor.slice(0, 256) : '';
      const added: unknown[] = [], modified: unknown[] = [], removed: string[] = [];
      let more = true, pages = 0;
      while (more && pages < 12) {
        const body: Record<string, unknown> = { access_token: at, count: 500 }; if (cursor) body.cursor = cursor;
        const j = await plaid('/transactions/sync', body);
        (j.added || []).forEach((t: any) => added.push(t)); (j.modified || []).forEach((t: any) => modified.push(t)); (j.removed || []).forEach((t: any) => removed.push(t.transaction_id));
        if (j.next_cursor) cursor = j.next_cursor; more = !!j.has_more; pages++;
      }
      let accts: any[] = [], balanceMode = 'live', balanceError: string | null = null;
      try { accts = (await plaid('/accounts/balance/get', { access_token: at })).accounts || []; }
      catch (e) { if (e instanceof Fail && ['NOT_SET_UP','ITEM_LOGIN_REQUIRED'].includes(e.code)) throw e; balanceMode='cached'; balanceError=e instanceof Fail?e.code:'BALANCE_UNAVAILABLE'; accts = (await plaid('/accounts/get', { access_token: at })).accounts || []; }
      let credit: any[] = [], liabNote: string | null = null;
      try {
        const l = await plaid('/liabilities/get', { access_token: at });
        credit = ((l.liabilities || {}).credit || []).map((c: any) => {
          const aprs = c.aprs || [], p = aprs.find((a: any) => a.apr_type === 'purchase_apr') || aprs[0];
          return { account_id: c.account_id, apr: p ? p.apr_percentage : null, min: c.minimum_payment_amount ?? null, due: c.next_payment_due_date ?? null, overdue: c.is_overdue ?? null, stmt: c.last_statement_balance ?? null, last_payment_amount: c.last_payment_amount ?? null, last_payment_date: c.last_payment_date ?? null };
        });
      } catch (e) { liabNote = e instanceof Fail ? e.code : 'ERR'; }
      const slim = (t: any) => ({ id: t.transaction_id, account_id: t.account_id, amount: t.amount, date: t.date, name: t.merchant_name || t.name || 'Transaction', pending: !!t.pending });
      return json({
        cursor, added: added.map(slim), modified: modified.map(slim), removed,
        accounts: accts.map((a: any) => ({ account_id: a.account_id, name: a.name, official: a.official_name || null, mask: a.mask || null, type: a.type, subtype: a.subtype || null, current: a.balances?.current ?? null, available: a.balances?.available ?? null, limit: a.balances?.limit ?? null })),
        credit, liab: liabNote, balance_mode: balanceMode, balance_error: balanceError,
      });
    }

    if (b.action === 'remove') {
      const at = str(b.access_token, 200); if (!at) throw new Fail('BAD_REQUEST', 'Missing access token.');
      await plaid('/item/remove', { access_token: at });
      return json({ ok: true });
    }

    throw new Fail('BAD_REQUEST', 'Unknown action.');
  } catch (e) {
    if (e instanceof Fail) {
      const msg = e.code === 'ITEM_LOGIN_REQUIRED' ? 'This bank needs you to sign in again. Remove it and connect it again.' : e.message;
      return json({ error: msg, code: e.code }, e.status);
    }
    return json({ error: 'Something went wrong.' }, 500);
  }
});
