/* Plaid: banks, cards and loans, including card limits, APRs and due dates.
   Plaid Link runs in a pop-up from Plaid. The per-bank access token is kept only in your
   encrypted vault; a stateless Supabase function holds the Plaid keys and relays calls. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const { esc, money, actions, uid } = PB;
const S = () => PB.S();
const st = PB.ui.conn = PB.ui.conn || { busy: false, msg: '', err: '', res: null };
const FN = 'pocketbook-plaid', LT = 'pocketbook.plaidlt', OA = 'pocketbook.oauth';
const REDIR = location.origin + location.pathname.replace(/[^/]*$/, '');
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
const l4 = n => { const m = String(n || '').match(/(?<!\d)\d{4}(?!\d)/g); return m ? m[m.length - 1] : null; };
const call = body => { if (!PB.fn) throw new Error('Not signed in.'); return PB.fn(FN, body); };
const items = () => (S().plaid && S().plaid.items) || [];
const typeOf = x => x.type === 'credit' ? 'credit' : x.type === 'loan' ? 'loan' : (x.type === 'investment' || x.type === 'brokerage') ? 'invest' : x.type === 'depository' ? (/saving|money market|^cd$/i.test(x.subtype || '') ? 'savings' : 'checking') : null;
const cKey = t => t.acct + '|' + t.date + '|' + (+t.amount).toFixed(2);

// ---------- card shown on Connect ----------
PB.plaidCard = () => {
  const its = items(), b = st.busy ? 'disabled' : '';
  const setup = `<details class="gd" style="margin:14px 0 0"><summary>First-time setup</summary><div class="bd"><ol>
    <li>Sign up at dashboard.plaid.com/signup and choose Personal use.</li>
    <li>In Developers, API, add this to Allowed redirect URIs:<br><b style="overflow-wrap:anywhere">${esc(REDIR)}</b></li>
    <li>In Developers, Keys, copy your client ID and Production secret.</li>
    <li>In Supabase, Edge Functions, Secrets, add PLAID_CLIENT_ID and PLAID_SECRET.</li></ol></div></details>`;
  if (!its.length) return `<div class="card" style="margin-bottom:14px"><h3>Plaid</h3><div class="sub" style="margin-bottom:12px">Banks, cards and loans. Free Trial plan, up to 10 connections.</div>
    <div class="tools"><button class="btn" data-act="plConnect" ${b}>${st.busy ? 'Working…' : 'Connect a bank'}</button></div>${setup}</div>`;
  return `<div class="card" style="margin-bottom:14px"><h3>Plaid <span class="pill">Connected</span></h3>
    ${its.map(i => `<div class="row"><div class="l wrap"><b>${esc(i.inst)}</b><span>Last request ${ago(i.last)} · ${esc(i.balanceMode==='live'?'Live balance endpoint succeeded':i.balanceMode==='cached'?'Cached balances only': 'Balance freshness unverified')}${i.balanceError?' · '+esc(i.balanceError):''}${i.liabilityError?' · Liabilities: '+esc(i.liabilityError):''}</span></div><button class="btn ghost" data-act="plRemove" data-id="${esc(i.id)}" ${b}>Remove</button></div>`).join('')}
    <div class="tools" style="margin-top:12px"><button class="btn" data-act="plSync" ${b}>${st.busy ? 'Working…' : 'Sync now'}</button><button class="btn ghost" data-act="plConnect" ${b}>Add bank</button></div>${setup}</div>`;
};

// ---------- Link ----------
const loadPlaid = () => window.Plaid ? Promise.resolve() : new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'; s.onload = ok; s.onerror = () => bad(new Error('Could not load Plaid. Check your connection.')); document.head.appendChild(s); });
async function openLink(token, received) {
  await loadPlaid();
  const h = window.Plaid.create({
    token, receivedRedirectUri: received || undefined,
    onSuccess: (pt, meta) => { try { localStorage.removeItem(LT); } catch (e) {} finish(pt, meta); },
    onExit: err => { if (err) { st.err = err.display_message || err.error_message || 'Plaid closed.'; PB.render(); } },
  });
  h.open();
}
const run = async fn => { st.busy = true; st.err = ''; st.msg = ''; PB.render(); try { await fn(); } catch (e) { st.err = e.message || 'Something went wrong.'; } st.busy = false; PB.render(); };

actions.plConnect = () => run(async () => {
  const r = await call({ action: 'link', redirect_uri: REDIR });
  try { localStorage.setItem(LT, r.link_token); } catch (e) {}
  st.busy = false; PB.render();
  await openLink(r.link_token);
});

function finish(publicToken, meta) {
  run(async () => {
    const r = await call({ action: 'exchange', public_token: publicToken });
    if (S().sample) { if (!confirm('This clears the sample data. Continue?')) return; PB.setS(PB.blank()); }
    const s = S(); s.plaid = s.plaid || { items: [] };
    const it = { id: r.item_id, token: r.access_token, inst: String((meta && meta.institution && meta.institution.name) || 'Bank').slice(0, 40), cursor: '', last: 0 };
    s.plaid.items.push(it); s.sample = false; PB.save();
    const o = await syncItem(it);
    st.msg = `Linked ${o.total} account${o.total === 1 ? '' : 's'}${o.merged ? ` (${o.merged} matched to ones you already had)` : ''}. ${o.nt} transaction${o.nt === 1 ? '' : 's'} added.` + (o.wait ? ' Your bank is still preparing history. Sync again in a minute.' : '');
  });
}

// ---------- sync ----------
async function syncItem(it) {
  const s = S(), res = await call({ action: 'sync', access_token: it.token, cursor: it.cursor || '' });
  if(S()!==s||!items().includes(it))throw Error('Connection changed during sync. Retry after unlocking.');
  let nt = 0, total = 0, merged = 0, changed=0;
  const credit = {}; (res.credit || []).forEach(c => { credit[c.account_id] = c; });
  (res.accounts || []).forEach(x => {
    const t = PB.knownCardName?.(it.inst+' '+(x.name||'')+' '+(x.official||''))?'credit':typeOf(x); if (!t || typeof x.current !== 'number') return;
    const debt = t === 'credit' || t === 'loan';
    let a = s.accounts.find(q => q.pid === x.account_id);
    if (!a) {
      const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,''); const inst=norm(it.inst); const hit=x.mask&&inst&&inst!=='bank'?s.accounts.filter(q=>!q.pid&&l4(q.name)===x.mask&&q.type===t&&norm(q.name).startsWith(inst)):[];
      if (hit.length === 1) { a = hit[0]; a.pid = x.account_id; a.typeLocked = true; merged++; }
      else {
        const base = String(x.name || x.official || 'Account'), nm = ((base.toLowerCase().includes(it.inst.toLowerCase()) ? '' : it.inst + ' ') + base + (x.mask ? ' (' + x.mask + ')' : '')).replace(/\s+/g, ' ').trim();
        a = { id: uid(), name: nm.slice(0, 70), type: t, balance: 0, pid: x.account_id }; s.accounts.push(a);
      }
    } else if (!a.userTypeLocked && a.type !== t) {a.type=t;a.typeLocked=false;}
    a.item = it.id; total++;
    const v=x.current,mode=res.balance_mode||'unknown';
    if(mode==='live'||a.balanceMode!=='live'){
      if(a.balance!==v)changed++;
      a.raw=PB.isDebt(a)?-v:v; a.balance=v; a.balanceAvailable=!PB.isDebt(a)&&Number.isFinite(x.available)?x.available:null;
      a.asOf=mode==='live'?Date.now():null;a.balanceMode=mode;
    }
    a.retrievedAt=Date.now();a.lastBalanceRequestMode=mode;a.balanceSource='plaid';a.providerType=x.type||null;a.providerSubtype=x.subtype||null;
    if (typeof x.limit === 'number' && x.limit > 0 && a.type === 'credit') a.limit = x.limit;
    const c = credit[x.account_id];
    if (c) { if (typeof c.apr === 'number') a.apr = c.apr; a.due = c.due || null; a.minPay = typeof c.min === 'number' ? c.min : null; a.overdue = typeof c.overdue==='boolean'?c.overdue:null; a.liabilityRetrievedAt=Date.now(); a.statementBalance=typeof c.stmt==='number'?c.stmt:null; a.lastPaymentAmount=typeof c.last_payment_amount==='number'?c.last_payment_amount:null; a.lastPaymentDate=c.last_payment_date||null; }
  });
  // Do not delete accounts or move obligations based on matching last four digits.
  const byPid = {}; s.accounts.forEach(a => { if (a.pid) byPid[a.pid] = a; });
  const other = new Set(s.txns.filter(t => t.sfid && !String(t.sfid).startsWith('pl:')).map(cKey));
  const have = new Set(s.txns.map(t => t.sfid).filter(Boolean));
  const mk = (x, a) => { const amt = -x.amount; const desc = String(x.name || 'Transaction').slice(0, 80); return { date: x.date, desc, amount: amt, cat: PB.guess(desc, amt), acct: a.id }; };
  (res.removed || []).forEach(id => { have.delete('pl:' + id); });
  if ((res.removed || []).length) { const rm = new Set(res.removed.map(id => 'pl:' + id)); s.txns = s.txns.filter(t => !rm.has(t.sfid)); }
  (res.modified || []).forEach(x => { const t = s.txns.find(q => q.sfid === 'pl:' + x.id); const a = byPid[x.account_id]; if (t && a && !x.pending) Object.assign(t, mk(x, a)); });
  (res.added || []).forEach(x => {
    const a = byPid[x.account_id]; if (!a || x.pending || typeof x.amount !== 'number') return;
    const k = 'pl:' + x.id; if (have.has(k)) return;
    const t = mk(x, a); if (other.has(cKey(t))) return;
    have.add(k); s.txns.push({ id: uid(), sfid: k, ...t }); nt++;
  });
  s.txns.sort((p, q) => q.date.localeCompare(p.date));
  if (res.cursor) it.cursor = res.cursor;
  it.last = Date.now();it.balanceMode=res.balance_mode||'unknown';it.balanceError=res.balance_error||null;it.liabilityError=res.liab||null;s.sample = false; PB.save();
  return { nt, total, merged, changed, mode:it.balanceMode, wait: !res.cursor };
}
actions.plSync = () => run(async () => {
  let nt = 0, total = 0, changed=0, wait = false;const modes=[];
  for (const it of items()) { const o = await syncItem(it); nt += o.nt; total += o.total;changed+=o.changed;modes.push(o.mode); wait = wait || o.wait; }
  st.msg = `${total} account(s) returned. ${changed} balance(s) changed; ${nt} new transaction(s). ${modes.every(m=>m==='live')?'Live balance endpoint succeeded.':'Some balances are cached or freshness is unknown.'}` + (wait ? ' Your bank is still preparing history. Try again in a minute.' : '');
});
actions.plRemove = el => {
  const it = items().find(i => i.id === el.dataset.id); if (!it) return;
  if (!confirm(`Remove ${it.inst}? Your accounts and history stay in Pocketbook.`)) return;
  run(async () => {
    try { await call({ action: 'remove', access_token: it.token }); } catch (e) { /* already gone at Plaid: still remove locally */ }
    const s = S(); s.plaid.items = s.plaid.items.filter(i => i !== it); s.accounts.forEach(a => { if (a.item === it.id) { delete a.pid; delete a.item; if(a.sfid&&a.sfSnapshot){a.raw=a.sfSnapshot.raw;a.balance=PB.isDebt(a)?-a.raw:a.raw;a.balanceAvailable=PB.isDebt(a)?null:a.sfSnapshot.available;a.asOf=a.sfSnapshot.asOf;a.balanceSource='simplefin';} } }); PB.save(); st.msg = 'Removed.';
  });
};

// ---------- coming back from a bank's own sign-in page ----------
try {
  if (/[?&]oauth_state_id=/.test(location.search)) { localStorage.setItem(OA, JSON.stringify({ href: location.href, t: Date.now() })); history.replaceState(null, '', location.pathname); }
} catch (e) {}
function resume() {
  if (!PB.isOpen || !PB.isOpen()) return;
  let o = null, lt = null; try { o = JSON.parse(localStorage.getItem(OA)); lt = localStorage.getItem(LT); } catch (e) {}
  if (!o) return;
  try { localStorage.removeItem(OA); } catch (e) {}
  if (!lt || Date.now() - o.t > 25 * 60 * 1000) { st.err = 'That sign-in took too long. Connect again.'; PB.go('connect'); return; }
  PB.go('connect'); openLink(lt, o.href).catch(e => { st.err = e.message; PB.render(); });
}
const prev = PB.afterRender; PB.afterRender = () => { if (prev) prev(); resume(); };
PB.plaid = { finish, syncItem };
})();
