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
const TYPE = n => /credit|card|visa|master|amex|discover/i.test(n) ? 'credit' : /loan|mortgage|auto|student/i.test(n) ? 'loan' : /saving|money market/i.test(n) ? 'savings' : /invest|brokerage|ira|401|retire/i.test(n) ? 'invest' : 'checking';
const day = e => { const d = new Date(e * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };

views.connect = () => {
  const s = S(), sf = s.sf;
  const accts = s.accounts.filter(a => a.sfid);
  const head = `<div class="pagehead"><h1>Connect</h1></div>`;
  const msg = (st.err ? `<div class="banner" role="alert"><span class="neg">${esc(st.err)}</span></div>` : '') + (st.msg ? `<div class="banner info"><span>${esc(st.msg)}</span></div>` : '');
  if (!sf) return `${head}${msg}<div class="card"><h3>SimpleFIN Bridge</h3>
    <p><span class="stepn">1</span><b>Link your banks</b></p><p style="margin:0 0 14px"><a class="btn ghost" href="https://bridge.simplefin.org/simplefin/create" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;color:var(--text)">Open SimpleFIN</a></p>
    <p><span class="stepn">2</span><b>Paste the setup token</b></p>
    <textarea id="sf_tok" rows="3" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Setup token"></textarea>
    <div class="tools" style="margin-top:12px"><button class="btn" data-act="sfConnect" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Connecting…' : 'Connect'}</button></div></div>`;
  return `${head}${msg}<div class="card"><h3>SimpleFIN <span class="pill">Connected</span></h3><div class="sub" style="margin-bottom:12px">Synced ${ago(sf.last)}</div>
    <div class="tools"><button class="btn" data-act="sfSync" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Syncing…' : 'Sync now'}</button><button class="btn ghost" data-act="sfOff">Disconnect</button></div></div>
    ${accts.length ? `<div class="card"><h3>Linked accounts</h3>${accts.map(a => `<div class="row"><div class="l"><b>${esc(a.name)}</b><span>${a.type}</span></div><span class="num ${PB.isDebt(a) ? 'neg' : ''}">${money(a.balance, 2)}</span></div>`).join('')}</div>` : ''}`;
};

async function call(body) {
  if (!PB.fn) throw new Error('Not signed in.');
  return PB.fn(FN, body);
}
async function sync(first) {
  const s = S(), res = await call({ action: 'accounts', access_url: s.sf.url, days: first ? 90 : 30 });
  const org = {}; (res.connections || []).forEach(c => { org[c.conn_id] = c.name; });
  let na = 0, nt = 0;
  (res.accounts || []).forEach(x => {
    const bal = parseFloat(x.balance); if (isNaN(bal)) return;
    const nm = ((org[x.conn_id] ? org[x.conn_id] + ' ' : '') + (x.name || 'Account')).replace(/\s+/g, ' ').trim();
    let a = s.accounts.find(q => q.sfid === x.id);
    if (!a) { a = { id: uid(), name: nm, type: TYPE(nm), balance: 0, sfid: x.id }; s.accounts.push(a); na++; }
    a.balance = PB.isDebt(a) ? -bal : bal; a.asOf = x['balance-date'] || null;
    const have = new Set(s.txns.map(t => t.sfid).filter(Boolean));
    (x.transactions || []).forEach(t => {
      if (t.pending) return; const k = x.id + ':' + t.id; if (have.has(k)) return;
      const amt = parseFloat(t.amount); if (isNaN(amt)) return;
      const desc = String(t.description || 'Transaction').slice(0, 80);
      s.txns.push({ id: uid(), sfid: k, date: day(t.posted || Date.now() / 1000), desc, amount: amt, cat: PB.guess(desc, amt), acct: a.id }); nt++;
    });
  });
  s.txns.sort((p, q) => q.date.localeCompare(p.date));
  s.sf.last = Date.now(); s.sample = false; PB.save();
  const errs = (res.errlist || []).map(e => String(e.msg || e.code).slice(0, 120));
  return { na, nt, errs };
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
    st.msg = `Added ${o.na} account${o.na === 1 ? '' : 's'} and ${o.nt} transaction${o.nt === 1 ? '' : 's'}.` + (o.errs.length ? ' ' + o.errs.join(' ') : '');
  });
};
actions.sfSync = () => run(async () => { const o = await sync(false); st.msg = `${o.nt} new transaction${o.nt === 1 ? '' : 's'}.` + (o.errs.length ? ' ' + o.errs.join(' ') : ''); });
actions.sfOff = () => { if (!confirm('Disconnect SimpleFIN? Your accounts and history stay. To revoke access fully, remove the app in SimpleFIN.')) return; delete S().sf; S().accounts.forEach(a => delete a.sfid); PB.save(); st.msg = 'Disconnected.'; st.err = ''; PB.render(); };
})();
