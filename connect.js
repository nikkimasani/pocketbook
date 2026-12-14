/* Connect: live balances and transactions through SimpleFIN Bridge.
   The access URL is a secret. It lives only in your encrypted vault and is sent to a
   stateless relay (Supabase function) on each sync. Nothing is stored there. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const { esc, views, actions, money, ic, uid } = PB;
const S = () => PB.S();
const st = PB.ui.conn = { busy: false, msg: '', err: '', res: null };
const FN = 'pocketbook-simplefin';
const CARD = /\b(credit|card|visa|mastercard|amex|discover|savor|savorone|quicksilver|venture|platinum|sapphire|freedom|bonvoy|skymiles|mission lane|rewards)\b/i;
const TYPE = (n, bal) => /\bchecking\b/i.test(n) ? 'checking' : /saving|money market|\bcd\b|certificate/i.test(n) ? 'savings' : /loan|mortgage|\bauto\b|student|heloc/i.test(n) ? 'loan' : /invest|brokerage|\bira\b|401|retire|roth/i.test(n) ? 'invest' : CARD.test(n) ? 'credit' : bal < 0 ? 'credit' : 'checking';
const l4 = n => { const m = String(n || '').match(/(?<!\d)\d{4}(?!\d)/g); return m ? m[m.length - 1] : null; };
const day = e => { const d = new Date(e * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };

views.connect = () => {
  const s = S(), sf = s.sf;
  const accts = s.accounts.filter(a => a.sfid || a.pid);
  const head = `<div class="pagehead"><h1>Connect</h1></div>`;
  const msg = (st.err ? `<div class="banner" role="alert"><span class="neg">${esc(st.err)}</span></div>` : '') + (st.msg ? `<div class="banner info"><span>${esc(st.msg)}</span></div>` : '');
  if (!sf) return `${head}${msg}${PB.plaidCard ? PB.plaidCard() : ''}<div class="card"><h3>SimpleFIN Bridge</h3>
    <p><span class="stepn">1</span><b>Link your banks</b></p><p style="margin:0 0 14px"><a class="btn ghost" href="https://bridge.simplefin.org/simplefin/create" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;color:var(--text)">Open SimpleFIN</a></p>
    <p><span class="stepn">2</span><b>Paste the setup token</b></p>
    <textarea id="sf_tok" rows="3" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Setup token"></textarea>
    <div class="tools" style="margin-top:12px"><button class="btn" data-act="sfConnect" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Connecting…' : 'Connect'}</button></div></div>`;
  return `${head}${msg}${PB.plaidCard ? PB.plaidCard() : ''}<div class="card"><h3>SimpleFIN <span class="pill">Connected</span></h3><div class="sub" style="margin-bottom:12px">Synced ${ago(sf.last)}</div>
    <div class="tools"><button class="btn" data-act="sfSync" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Syncing…' : 'Sync now'}</button><button class="btn ghost" data-act="sfOff">Disconnect</button></div></div>
    ${accts.length ? `<div class="card"><h3>Linked accounts</h3>${accts.map(a => `<div class="row"><div class="l wrap"><b>${esc(a.name)}</b><span>${a.type === 'credit' ? 'credit card' : a.type}${a.type === 'credit' && !a.limit ? ' · add limit' : ''}${a.due && a.due >= new Date().toISOString().slice(0, 10) ? ' · due ' + new Date(a.due + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}${a.minPay ? ' · min ' + money(a.minPay) : ''}${a.sfid && a.sfn != null ? ' · ' + a.sfn + ' txns' : ''}</span></div><span class="num ${PB.isDebt(a) ? 'neg' : ''}">${money(a.balance, 2)}</span><button class="x" data-act="sfEdit" data-id="${a.id}" aria-label="Edit">✎</button></div>`).join('')}</div>` : ''}`;
};

async function call(body) {
  if (!PB.fn) throw new Error('Not signed in.');
  return PB.fn(FN, body);
}
async function sync(first) {
  const s = S(), res = await call({ action: 'accounts', access_url: s.sf.url, days: first ? 90 : 30 });
  const org = {}; (res.connections || []).forEach(c => { org[c.conn_id] = c.name; });
  let na = 0, nt = 0, nm_ = 0, total = 0;
  const have = new Set(s.txns.map(t => t.sfid).filter(Boolean));
  const plk = new Set(s.txns.filter(t => String(t.sfid || '').startsWith('pl:')).map(t => t.acct + '|' + t.date + '|' + (+t.amount).toFixed(2)));
  (res.accounts || []).forEach(x => {
    const bal = parseFloat(x.balance); if (isNaN(bal)) return;
    const nm = ((org[x.conn_id] ? org[x.conn_id] + ' ' : '') + (x.name || 'Account')).replace(/\s+/g, ' ').trim();
    const t = TYPE(nm, bal);
    let a = s.accounts.find(q => q.sfid === x.id);
    if (!a) {
      const k = l4(nm), debt = t === 'credit' || t === 'loan';
      const hit = k ? s.accounts.filter(q => !q.sfid && l4(q.name) === k && PB.isDebt(q) === debt) : [];
      if (hit.length === 1) { a = hit[0]; a.sfid = x.id; a.typeLocked = true; nm_++; }
      else { a = { id: uid(), name: nm, type: t, balance: 0, sfid: x.id }; s.accounts.push(a); na++; }
    } else if (!a.typeLocked && a.type !== t) a.type = t;
    total++; if (!a.pid) { a.raw = bal; a.balance = PB.isDebt(a) ? -bal : bal; } a.asOf = x['balance-date'] || null; a.sfn = (x.transactions || []).length;
    (x.transactions || []).forEach(t => {
      if (t.pending) return; const k = x.id + ':' + t.id; if (have.has(k)) return; have.add(k);
      const amt = parseFloat(t.amount); if (isNaN(amt)) return;
      const desc = String(t.description || 'Transaction').slice(0, 80);
      const dd = day(t.posted || Date.now() / 1000); if (plk.has(a.id + '|' + dd + '|' + amt.toFixed(2))) return;
      s.txns.push({ id: uid(), sfid: k, date: dd, desc, amount: amt, cat: PB.guess(desc, amt), acct: a.id }); nt++;
    });
  });
  s.txns.sort((p, q) => q.date.localeCompare(p.date));
  s.sf.last = Date.now(); s.sample = false; PB.save();
  const errs = (res.errlist || []).map(e => String(e.msg || e.code).slice(0, 120));
  return { na, nt, total, merged: nm_, errs };
}
const run = async fn => { st.busy = true; st.err = ''; st.msg = ''; PB.render(); try { await fn(); } catch (e) { st.err = e.message || 'Something went wrong.'; } st.busy = false; PB.render(); };

actions.sfConnect = () => {
  const tok = (document.getElementById('sf_tok') || {}).value;
  if (!tok || !tok.trim()) { st.err = 'Paste the setup token first.'; return PB.render(); }
  if (S().sample && !confirm('This clears the sample data. Continue?')) return;
  run(async () => {
    const r = await call({ action: 'claim', token: tok });
    if (S().sample) PB.setS(PB.blank());
    S().sf = { url: r.access_url, last: 0 };
    const o = await sync(true);
    st.msg = `Linked ${o.total} account${o.total === 1 ? '' : 's'}${o.merged ? ` (${o.merged} matched to ones you already had)` : ''}. ${o.nt} transaction${o.nt === 1 ? '' : 's'} added.` + (o.errs.length ? ' ' + o.errs.join(' ') : '');
  });
};
actions.sfSync = () => run(async () => { const o = await sync(false); st.msg = `Updated ${o.total} account${o.total === 1 ? '' : 's'}. ${o.nt} new transaction${o.nt === 1 ? '' : 's'}.` + (o.errs.length ? ' ' + o.errs.join(' ') : ''); });
actions.sfEdit = el => {
  const a = PB.acct(el.dataset.id); if (!a) return;
  PB.ask('Edit account', [{ n: 'type', l: 'Type', v: a.type, opts: [{ v: 'checking', t: 'Checking' }, { v: 'savings', t: 'Savings' }, { v: 'invest', t: 'Investments' }, { v: 'credit', t: 'Credit card' }, { v: 'loan', t: 'Loan' }] }, { n: 'limit', l: 'Credit limit (cards only)', t: 'number', v: a.limit }], v => {
    a.type = v.type; a.typeLocked = true; if (typeof a.raw === 'number') a.balance = PB.isDebt(a) ? -a.raw : a.raw;
    if (v.limit > 0 && a.type === 'credit') a.limit = v.limit; PB.save(); PB.render();
  });
};
actions.sfOff = () => { if (!confirm('Disconnect SimpleFIN? Your accounts and history stay. To revoke access fully, remove the app in SimpleFIN.')) return; delete S().sf; S().accounts.forEach(a => delete a.sfid); PB.save(); st.msg = 'Disconnected.'; st.err = ''; PB.render(); };
})();
