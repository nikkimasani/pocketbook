(() => {
'use strict';
const KEY = 'pocketbook.v1';
const CATS = ['Groceries','Dining','Transport','Home','Utilities','Health','Shopping','Fun','Travel','Income','Other'];
const $ = (s, el = document) => el.querySelector(s);
const money = (n, d = 0) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const monthOf = d => d.slice(0, 7);
const isDebt = a => a.type === 'credit' || a.type === 'loan';

function sample() {
  const now = new Date(); const ym = (off) => { const d = new Date(now.getFullYear(), now.getMonth() - off, 1); return d.toISOString().slice(0, 7); };
  const t = [];
  [0, 1, 2].forEach(o => {
    const m = ym(o);
    t.push({ id: uid(), date: m + '-01', desc: 'Paycheck', amount: 3400, cat: 'Income', acct: 'a1' });
    t.push({ id: uid(), date: m + '-02', desc: 'Rent', amount: -1450, cat: 'Home', acct: 'a1' });
    t.push({ id: uid(), date: m + '-05', desc: 'Grocery run', amount: -(96 + o * 7), cat: 'Groceries', acct: 'a3' });
    t.push({ id: uid(), date: m + '-08', desc: 'Electric bill', amount: -88, cat: 'Utilities', acct: 'a1' });
    t.push({ id: uid(), date: m + '-10', desc: 'Dinner out', amount: -(54 + o * 5), cat: 'Dining', acct: 'a3' });
    t.push({ id: uid(), date: m + '-12', desc: 'Gas', amount: -46, cat: 'Transport', acct: 'a3' });
    t.push({ id: uid(), date: m + '-15', desc: 'Pharmacy', amount: -23, cat: 'Health', acct: 'a3' });
    t.push({ id: uid(), date: m + '-18', desc: 'Streaming', amount: -16, cat: 'Fun', acct: 'a3' });
    t.push({ id: uid(), date: m + '-21', desc: 'Weekend market', amount: -61, cat: 'Groceries', acct: 'a3' });
  });
  const y = now.getFullYear();
  return {
    sample: true,
    accounts: [
      { id: 'a1', name: 'Everyday checking', type: 'checking', balance: 2840 },
      { id: 'a2', name: 'Rainy day savings', type: 'savings', balance: 6200 },
      { id: 'a3', name: 'Rewards card', type: 'credit', balance: 640, limit: 7500, apr: 24.9, opened: y - 6 },
      { id: 'a4', name: 'Student loan', type: 'loan', balance: 6400, apr: 4.5, opened: y - 5 },
    ],
    txns: t.sort((a, b) => b.date.localeCompare(a.date)),
    budgets: { Groceries: 450, Dining: 150, Transport: 120, Utilities: 150, Fun: 80, Shopping: 120 },
    goals: [{ id: uid(), name: 'Emergency fund', target: 10000, saved: 6200 }, { id: uid(), name: 'Trip fund', target: 2400, saved: 650 }],
    credit: { history: [{ date: ym(5) + '-15', score: 688 }, { date: ym(3) + '-15', score: 701 }, { date: ym(1) + '-15', score: 712 }], inquiries: 1, missed: 0 },
  };
}
const blank = () => ({ sample: false, accounts: [], txns: [], budgets: {}, goals: [], credit: { history: [], inquiries: 0, missed: 0 } });
// State is never written to plain localStorage. auth.js loads it after sign-in and stores it encrypted.
let S = sample();
const save = () => { if (window.PB && PB.onSave) PB.onSave(S); };
const acct = id => S.accounts.find(a => a.id === id);

// ---------- derived ----------
function netWorth() { return S.accounts.reduce((s, a) => s + (isDebt(a) ? -a.balance : a.balance), 0); }
function monthTxns(m) { return S.txns.filter(t => monthOf(t.date) === m); }
function spendByCat(m) { const o = {}; monthTxns(m).filter(t => t.amount < 0 && t.cat !== 'Income').forEach(t => o[t.cat] = (o[t.cat] || 0) - t.amount); return o; }
function curMonth() { return today().slice(0, 7); }
function utilization() {
  const cards = S.accounts.filter(a => a.type === 'credit' && a.limit > 0);
  const lim = cards.reduce((s, a) => s + a.limit, 0), bal = cards.reduce((s, a) => s + a.balance, 0);
  return { lim, bal, pct: lim ? bal / lim * 100 : null };
}
function creditFactors() {
  const u = utilization(); const f = [];
  const g = (v, cuts) => { for (let i = 0; i < cuts.length; i++) if (v <= cuts[i]) return 'ABCD'[i]; return 'F'; };
  f.push({ n: 'Card utilization', w: 'High impact', g: u.pct == null ? '–' : g(u.pct, [9, 29, 49, 74]), t: u.pct == null ? 'Add a credit card with a limit' : `${u.pct.toFixed(0)}% of ${money(u.lim)} used. Under 30% is solid; under 10% is best.` });
  const m = S.credit.missed;
  f.push({ n: 'Payment history', w: 'High impact', g: m === 0 ? 'A' : m === 1 ? 'C' : m <= 3 ? 'D' : 'F', t: m === 0 ? 'No missed payments recorded.' : `${m} late payment${m > 1 ? 's' : ''} recorded. On-time payments from here forward help most.` });
  const yrs = S.accounts.filter(a => a.opened).map(a => new Date().getFullYear() - a.opened);
  const age = yrs.length ? Math.max(...yrs) : null;
  f.push({ n: 'Account age', w: 'Medium impact', g: age == null ? '–' : age >= 7 ? 'A' : age >= 4 ? 'B' : age >= 2 ? 'C' : 'D', t: age == null ? 'Add an opening year to an account' : `Oldest account is about ${age} years old. Keep it open.` });
  const types = new Set(S.accounts.filter(isDebt).map(a => a.type)).size;
  f.push({ n: 'Credit mix', w: 'Low impact', g: types >= 2 ? 'A' : types === 1 ? 'C' : '–', t: types >= 2 ? 'You have both revolving and installment credit.' : 'A mix of cards and loans helps a little over time.' });
  const q = S.credit.inquiries;
  f.push({ n: 'Hard inquiries', w: 'Low impact', g: q === 0 ? 'A' : q <= 2 ? 'B' : q <= 5 ? 'C' : 'D', t: `${q} hard inquir${q === 1 ? 'y' : 'ies'} in the last 2 years.` });
  return f;
}
const band = s => s >= 800 ? 'Exceptional' : s >= 740 ? 'Very good' : s >= 670 ? 'Good' : s >= 580 ? 'Fair' : 'Poor';

// ---------- charts ----------
function donut(data) {
  const tot = data.reduce((s, d) => s + d.v, 0); if (!tot) return '<div class="empty">No spending yet this month.</div>';
  const cols = ['#2f5d46', '#b4532f', '#b98a1d', '#5b7f95', '#8a6a8f', '#7a8f4e', '#c28a6b', '#4f6b66'];
  let a0 = -Math.PI / 2, paths = '', leg = '';
  data.forEach((d, i) => {
    const a1 = a0 + d.v / tot * Math.PI * 2, r = 70, ri = 44, c = 90, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => [c + rr * Math.cos(a), c + rr * Math.sin(a)].map(n => n.toFixed(2)).join(' ');
    const full = d.v / tot > .999;
    paths += full ? `<circle cx="90" cy="90" r="57" fill="none" stroke="${cols[i % 8]}" stroke-width="26"/>` :
      `<path d="M${p(a0, r)} A${r} ${r} 0 ${big} 1 ${p(a1, r)} L${p(a1, ri)} A${ri} ${ri} 0 ${big} 0 ${p(a0, ri)}Z" fill="${cols[i % 8]}"/>`;
    leg += `<div class="row"><div class="l"><b><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${cols[i % 8]};margin-right:8px"></span>${esc(d.k)}</b></div><span class="num">${money(d.v)}</span></div>`;
    a0 = a1;
  });
  return `<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 180 180" width="170" height="170">${paths}<text x="90" y="88" text-anchor="middle" font-size="11" fill="#6d746b">spent</text><text x="90" y="106" text-anchor="middle" font-size="15" font-weight="700" fill="#222b25">${money(tot)}</text></svg><div style="flex:1;min-width:160px">${leg}</div></div>`;
}
function trend(pts) {
  if (pts.length < 2) return '<div class="empty">Add your score each month to see a trend.</div>';
  const W = 520, H = 150, p = 28, lo = Math.min(...pts.map(x => x.score)) - 15, hi = Math.max(...pts.map(x => x.score)) + 15;
  const X = i => p + i * (W - p * 2) / (pts.length - 1), Y = v => H - p - (v - lo) / (hi - lo) * (H - p * 2);
  const d = pts.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x.score).toFixed(1)).join(' ');
  const dots = pts.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.score)}" r="3.5" fill="#2f5d46"/><text x="${X(i)}" y="${Y(x.score) - 9}" text-anchor="middle" font-size="11" fill="#222b25">${x.score}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%"><path d="${d}" fill="none" stroke="#2f5d46" stroke-width="2"/>${dots}</svg>`;
}
function gauge(score) {
  const f = Math.max(0, Math.min(1, (score - 300) / 550)), a = Math.PI * (1 - f), r = 90, cx = 110, cy = 105;
  const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
  return `<svg class="gauge" viewBox="0 0 220 130"><path d="M20 105 A90 90 0 0 1 200 105" fill="none" stroke="#ddd6c6" stroke-width="14" stroke-linecap="round"/><path d="M20 105 A90 90 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="#2f5d46" stroke-width="14" stroke-linecap="round"/><text x="110" y="100" text-anchor="middle" font-family="Georgia,serif" font-size="42" font-weight="700" fill="#222b25">${score}</text><text x="110" y="122" text-anchor="middle" font-size="13" fill="#6d746b">${band(score)}</text></svg>`;
}

// ---------- views ----------
const views = {
  overview() {
    const m = curMonth(), sp = spendByCat(m), spent = Object.values(sp).reduce((a, b) => a + b, 0);
    const inc = monthTxns(m).filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const last = S.credit.history.slice(-1)[0];
    const data = Object.entries(sp).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
    const nw = netWorth(); const assets = S.accounts.filter(a => !isDebt(a)).reduce((s, a) => s + a.balance, 0), debts = S.accounts.filter(isDebt).reduce((s, a) => s + a.balance, 0);
    return `${S.sample ? `<div class="banner"><span>You're looking at sample numbers. Clear them to start with your own.</span><button class="btn" data-act="clear">Start fresh</button></div>` : ''}
    <div class="pagehead"><div><div class="sub">Net worth</div><div class="big num ${nw < 0 ? 'neg' : ''}">${money(nw)}</div></div><div class="sub num">${money(assets)} owned · ${money(debts)} owed</div></div>
    <div class="grid g3">
      <div class="card"><h3>Income this month</h3><div class="big num pos" style="font-size:28px">${money(inc)}</div></div>
      <div class="card"><h3>Spent this month</h3><div class="big num" style="font-size:28px">${money(spent)}</div></div>
      <div class="card"><h3>Left over</h3><div class="big num ${inc - spent < 0 ? 'neg' : 'pos'}" style="font-size:28px">${money(inc - spent)}</div></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h3>Where it went</h3>${donut(data)}</div>
      <div class="card"><h3>Credit score <button class="link" data-go="credit">Open</button></h3>${last ? gauge(last.score) : '<div class="empty">Log your first score on the Credit tab.</div>'}</div>
    </div>
    <div class="card" style="margin-top:14px"><h3>Latest activity <button class="link" data-go="money">See all</button></h3>${S.txns.slice(0, 5).map(txnRow).join('') || '<div class="empty">No transactions yet.</div>'}</div>`;
  },
  money() {
    const q = (ui.q || '').toLowerCase(), c = ui.cat || '';
    const list = S.txns.filter(t => (!q || t.desc.toLowerCase().includes(q)) && (!c || t.cat === c));
    return `<div class="pagehead"><h1>Money</h1><div class="tools"><button class="btn" data-act="addTxn">Add transaction</button><button class="btn ghost" data-act="importCsv">Import CSV</button></div></div>
    <div class="tools" style="margin-bottom:10px"><input id="q" placeholder="Search" value="${esc(ui.q || '')}"><select id="cf"><option value="">All categories</option>${CATS.map(x => `<option ${x === c ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <div class="card">${list.slice(0, 200).map(txnRow).join('') || '<div class="empty">Nothing matches.</div>'}</div>`;
  },
  budgets() {
    const sp = spendByCat(curMonth());
    const rows = Object.entries(S.budgets).map(([k, lim]) => {
      const s = sp[k] || 0, p = Math.min(100, s / lim * 100), cls = s > lim ? 'over' : p > 80 ? 'warn' : '';
      return `<div style="padding:10px 0;border-top:1px solid var(--line)"><div class="row" style="border:0;padding:0 0 6px"><div class="l"><b>${esc(k)}</b></div><span class="num ${s > lim ? 'neg' : ''}">${money(s)} of ${money(lim)}</span><button class="x" data-act="delBudget" data-k="${esc(k)}" aria-label="Remove">×</button></div><div class="bar ${cls}"><i style="width:${p}%"></i></div><div class="sub" style="margin-top:4px">${s > lim ? money(s - lim) + ' over' : money(lim - s) + ' left'}</div></div>`;
    }).join('');
    const goals = S.goals.map(g => { const p = Math.min(100, g.saved / g.target * 100); return `<div style="padding:10px 0;border-top:1px solid var(--line)"><div class="row" style="border:0;padding:0 0 6px"><div class="l"><b>${esc(g.name)}</b></div><span class="num">${money(g.saved)} of ${money(g.target)}</span><button class="x" data-act="delGoal" data-id="${g.id}" aria-label="Remove">×</button></div><div class="bar"><i style="width:${p}%"></i></div><div style="margin-top:6px"><button class="link" data-act="fundGoal" data-id="${g.id}">Add to goal</button></div></div>`; }).join('');
    return `<div class="pagehead"><h1>Budgets</h1><div class="sub">${new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' })}</div></div>
    <div class="grid g2"><div class="card"><h3>Monthly limits <button class="link" data-act="addBudget">Add</button></h3>${rows || '<div class="empty">Set a limit for a category.</div>'}</div>
    <div class="card"><h3>Goals <button class="link" data-act="addGoal">Add</button></h3>${goals || '<div class="empty">What are you saving toward?</div>'}</div></div>`;
  },
  accounts() {
    const grp = (t, title) => { const l = S.accounts.filter(a => t.includes(a.type)); if (!l.length) return ''; return `<div class="card" style="margin-bottom:14px"><h3>${title}</h3>${l.map(a => `<div class="row"><div class="l"><b>${esc(a.name)}</b><span>${a.type}${a.limit ? ' · limit ' + money(a.limit) : ''}${a.apr ? ' · ' + a.apr + '% APR' : ''}</span></div><span class="num ${isDebt(a) ? 'neg' : ''}">${money(a.balance, 2)}</span><button class="x" data-act="editAcct" data-id="${a.id}" aria-label="Edit">✎</button></div>`).join('')}</div>`; };
    return `<div class="pagehead"><h1>Accounts</h1><button class="btn" data-act="addAcct">Add account</button></div>
    ${grp(['checking', 'savings', 'invest'], 'Cash and savings')}${grp(['credit'], 'Credit cards')}${grp(['loan'], 'Loans') || ''}
    ${S.accounts.length ? '' : '<div class="card empty">No accounts yet.</div>'}
    <p class="sub">Balances are entered by hand and stay on this device. Nothing is sent anywhere.</p>`;
  },
  credit() {
    const h = S.credit.history, last = h[h.length - 1], prev = h[h.length - 2], f = creditFactors(), u = utilization();
    const delta = last && prev ? last.score - prev.score : 0;
    return `<div class="pagehead"><h1>Credit</h1><button class="btn" data-act="logScore">Log score</button></div>
    <div class="grid g2"><div class="card"><h3>Latest score</h3>${last ? gauge(last.score) + `<div class="sub" style="text-align:center">${delta ? (delta > 0 ? '▲ ' : '▼ ') + Math.abs(delta) + ' since last check · ' : ''}${last.date}</div>` : '<div class="empty">Enter the score from your bank or card app.</div>'}</div>
    <div class="card"><h3>Trend</h3>${trend(h.slice(-8))}</div></div>
    <div class="card" style="margin-top:14px"><h3>What shapes your score <button class="link" data-act="creditFacts">Edit late payments / inquiries</button></h3>${f.map(x => `<div class="factor"><div class="grade ${'AB'.includes(x.g) ? 'pos' : 'CDF'.includes(x.g) ? 'neg' : ''}">${x.g}</div><b>${x.n} <span class="sub">· ${x.w}</span></b><span class="sub" style="grid-column:2">${x.t}</span></div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><h3>Utilization what-if</h3>${u.pct == null ? '<div class="empty">Add a credit card with a limit first.</div>' : `<div class="sub">Pay down your cards and see where utilization lands.</div><label for="pay">Extra payment: <b id="payv">$0</b></label><input type="range" id="pay" min="0" max="${Math.round(u.bal)}" step="10" value="0"><div class="num" style="margin-top:8px">Utilization: <b id="payu">${u.pct.toFixed(0)}%</b></div>`}</div>
    <p class="sub">Scores here are numbers you log yourself, and the grades are rough rules of thumb. They are not an official credit report. Get free reports at annualcreditreport.com.</p>`;
  },
};
function txnRow(t) { const a = acct(t.acct); return `<div class="row"><div class="l"><b>${esc(t.desc)}</b><span>${t.date} · ${esc(t.cat)}${a ? ' · ' + esc(a.name) : ''}</span></div><span class="num ${t.amount > 0 ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${money(t.amount, 2)}</span><button class="x" data-act="delTxn" data-id="${t.id}" aria-label="Delete">×</button></div>`; }

// ---------- shell ----------
const TABS = [['overview', 'Overview'], ['money', 'Money'], ['budgets', 'Budgets'], ['accounts', 'Accounts'], ['credit', 'Credit']];
const ui = { tab: (location.hash || '#overview').slice(1) };
if (!views[ui.tab]) ui.tab = 'overview';
function render() {
  $('#nav').innerHTML = TABS.map(([k, n]) => `<button data-go="${k}" ${k === ui.tab ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  $('#view').innerHTML = views[ui.tab]();
  const q = $('#q'); if (q) q.oninput = e => { ui.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  const cf = $('#cf'); if (cf) cf.onchange = e => { ui.cat = e.target.value; render(); };
  const pay = $('#pay'); if (pay) { const u = utilization(); pay.oninput = () => { const v = +pay.value; $('#payv').textContent = money(v); $('#payu').textContent = Math.max(0, (u.bal - v) / u.lim * 100).toFixed(0) + '%'; }; }
}
const go = t => { ui.tab = t; history.replaceState(null, '', '#' + t); render(); scrollTo(0, 0); };

// ---------- dialogs ----------
const dlg = $('#dlg'), form = $('#dlgForm');
function ask(title, fields, ok) {
  form.innerHTML = `<h2>${title}</h2>${fields.map(f => `<label for="f_${f.n}">${f.l}</label>${f.opts ? `<select id="f_${f.n}">${f.opts.map(o => `<option value="${esc(o.v ?? o)}" ${(o.v ?? o) == f.v ? 'selected' : ''}>${esc(o.t ?? o)}</option>`).join('')}</select>` : `<input id="f_${f.n}" type="${f.t || 'text'}" step="${f.t === 'number' ? 'any' : ''}" value="${esc(f.v ?? '')}">`}`).join('')}<div class="acts"><button type="button" class="btn ghost" id="dc">Cancel</button><button class="btn" id="dok">Save</button></div>`;
  dlg.showModal();
  $('#dc').onclick = () => dlg.close();
  form.onsubmit = e => { e.preventDefault(); const v = {}; fields.forEach(f => { const x = $('#f_' + f.n).value; v[f.n] = f.t === 'number' ? parseFloat(x) : x; }); if (ok(v) !== false) dlg.close(); };
  const first = form.querySelector('input,select'); if (first) first.focus();
}
const acctOpts = () => S.accounts.map(a => ({ v: a.id, t: a.name }));
function parseCsv(text) {
  const rows = text.trim().split(/\r?\n/).map(l => { const o = []; let c = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(c); c = ''; } else c += ch; } o.push(c); return o; });
  const hd = rows.shift().map(h => h.trim().toLowerCase());
  const di = hd.findIndex(h => h.includes('date')), ni = hd.findIndex(h => /desc|name|merchant|memo/.test(h)), ai = hd.findIndex(h => /^amount|debit|value/.test(h)), ci = hd.findIndex(h => h.includes('categ'));
  if (di < 0 || ai < 0) return null;
  const out = [];
  rows.forEach(r => { const amt = parseFloat((r[ai] || '').replace(/[$,\s]/g, '')); const d = new Date(r[di]); if (isNaN(amt) || isNaN(d)) return; const cat = CATS.find(c => c.toLowerCase() === (r[ci] || '').trim().toLowerCase()) || guess(r[ni] || '', amt); out.push({ id: uid(), date: d.toISOString().slice(0, 10), desc: (r[ni] || 'Imported').trim(), amount: amt, cat, acct: S.accounts[0]?.id }); });
  return out;
}
function guess(d, amt) { d = d.toLowerCase(); if (amt > 0) return 'Income'; const m = [['Groceries', /grocer|market|kroger|heb|aldi|whole foods|trader/], ['Dining', /restaurant|cafe|coffee|pizza|taco|grill|doordash|uber eats/], ['Transport', /gas|fuel|shell|uber|lyft|parking|transit/], ['Utilities', /electric|water|internet|phone|utility/], ['Health', /pharm|clinic|dental|doctor/], ['Home', /rent|mortgage|home|hardware/], ['Fun', /netflix|spotify|movie|game|stream/], ['Travel', /airline|hotel|airbnb/]]; for (const [c, r] of m) if (r.test(d)) return c; return 'Other'; }

const actions = {
  clear() { S = blank(); save(); render(); },
  addTxn() {
    if (!S.accounts.length) return actions.addAcct();
    ask('Add transaction', [{ n: 'desc', l: 'What was it?' }, { n: 'amount', l: 'Amount (negative for spending)', t: 'number' }, { n: 'date', l: 'Date', t: 'date', v: today() }, { n: 'cat', l: 'Category', opts: CATS }, { n: 'acct', l: 'Account', opts: acctOpts() }], v => {
      if (!v.desc || isNaN(v.amount)) return false;
      const a = acct(v.acct); if (a) a.balance += isDebt(a) ? -v.amount : v.amount;
      S.txns.unshift({ id: uid(), ...v }); S.txns.sort((x, y) => y.date.localeCompare(x.date)); S.sample = false; save(); render();
    });
  },
  delTxn(el) { const t = S.txns.find(x => x.id === el.dataset.id); if (!t) return; const a = acct(t.acct); if (a) a.balance -= isDebt(a) ? -t.amount : t.amount; S.txns = S.txns.filter(x => x !== t); save(); render(); },
  importCsv() {
    ask('Import CSV', [{ n: 'file', l: 'Bank export with date, description and amount columns', t: 'file' }], () => false);
    const inp = $('#f_file'); inp.accept = '.csv,text/csv';
    inp.onchange = () => { const r = new FileReader(); r.onload = () => { const rows = parseCsv(String(r.result)); if (!rows) { alert('Could not find date and amount columns.'); return; } S.txns = rows.concat(S.txns).sort((x, y) => y.date.localeCompare(x.date)); S.sample = false; save(); dlg.close(); render(); }; r.readAsText(inp.files[0]); };
  },
  addAcct() { ask('Add account', [{ n: 'name', l: 'Name' }, { n: 'type', l: 'Type', opts: [{ v: 'checking', t: 'Checking' }, { v: 'savings', t: 'Savings' }, { v: 'invest', t: 'Investments' }, { v: 'credit', t: 'Credit card' }, { v: 'loan', t: 'Loan' }] }, { n: 'balance', l: 'Balance (amount owed for cards and loans)', t: 'number', v: 0 }, { n: 'limit', l: 'Credit limit (cards only)', t: 'number' }, { n: 'apr', l: 'APR % (optional)', t: 'number' }, { n: 'opened', l: 'Year opened (optional)', t: 'number' }], v => { if (!v.name || isNaN(v.balance)) return false; const a = { id: uid(), name: v.name, type: v.type, balance: v.balance }; if (!isNaN(v.limit)) a.limit = v.limit; if (!isNaN(v.apr)) a.apr = v.apr; if (!isNaN(v.opened)) a.opened = v.opened; S.accounts.push(a); S.sample = false; save(); render(); }); },
  editAcct(el) { const a = acct(el.dataset.id); ask('Edit ' + esc(a.name), [{ n: 'balance', l: 'Balance', t: 'number', v: a.balance }, ...(a.type === 'credit' ? [{ n: 'limit', l: 'Credit limit', t: 'number', v: a.limit }] : []), { n: 'del', l: 'Type "delete" to remove this account', v: '' }], v => { if (v.del === 'delete') { S.accounts = S.accounts.filter(x => x !== a); } else { if (!isNaN(v.balance)) a.balance = v.balance; if (v.limit > 0) a.limit = v.limit; } save(); render(); }); },
  addBudget() { ask('Monthly limit', [{ n: 'cat', l: 'Category', opts: CATS.filter(c => c !== 'Income') }, { n: 'lim', l: 'Limit per month', t: 'number' }], v => { if (!(v.lim > 0)) return false; S.budgets[v.cat] = v.lim; save(); render(); }); },
  delBudget(el) { delete S.budgets[el.dataset.k]; save(); render(); },
  addGoal() { ask('New goal', [{ n: 'name', l: 'Name' }, { n: 'target', l: 'Target amount', t: 'number' }, { n: 'saved', l: 'Saved so far', t: 'number', v: 0 }], v => { if (!v.name || !(v.target > 0)) return false; S.goals.push({ id: uid(), name: v.name, target: v.target, saved: v.saved || 0 }); save(); render(); }); },
  delGoal(el) { S.goals = S.goals.filter(g => g.id !== el.dataset.id); save(); render(); },
  fundGoal(el) { const g = S.goals.find(x => x.id === el.dataset.id); ask('Add to ' + esc(g.name), [{ n: 'amt', l: 'Amount', t: 'number' }], v => { if (!(v.amt > 0)) return false; g.saved += v.amt; save(); render(); }); },
  logScore() { ask('Log credit score', [{ n: 'score', l: 'Score (300–850)', t: 'number' }, { n: 'date', l: 'Date', t: 'date', v: today() }], v => { if (!(v.score >= 300 && v.score <= 850)) return false; S.credit.history.push({ date: v.date, score: Math.round(v.score) }); S.credit.history.sort((a, b) => a.date.localeCompare(b.date)); save(); render(); }); },
  creditFacts() { ask('Credit details', [{ n: 'missed', l: 'Late payments on record', t: 'number', v: S.credit.missed }, { n: 'inq', l: 'Hard inquiries, last 2 years', t: 'number', v: S.credit.inquiries }], v => { S.credit.missed = Math.max(0, v.missed || 0); S.credit.inquiries = Math.max(0, v.inq || 0); save(); render(); }); },
};
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a);
});
window.PB = { S: () => S, setS: v => { S = v; }, blank, sample, save, render, ask, money, esc, uid, today, isDebt, acct, $, ui, views, actions, TABS, dlg, form, go };
render();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
