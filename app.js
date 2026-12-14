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
const knownCardName = n => /\bcapital\s*one\b/i.test(n||'') && /\b(savor(?:one)?|platinum|quicksilver(?:one)?|venture(?:one|x)?)\b/i.test(n||'') && !/\b(savings|checking|360)\b/i.test(n||'');
function repairAccountTypes(s){
 let changed=0;
 for(const a of s.accounts||[]){
   if(!['checking','savings'].includes(a.type)||a.userTypeLocked||!knownCardName(a.name))continue;
   a.type='credit';a.balance=Math.abs(a.balance);if(typeof a.raw==='number')a.raw=-Math.abs(a.raw);a.balanceAvailable=null;
   a.typeLocked=false;changed++;
 }
 return changed;
}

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
function mergeAccounts(s,keepId,dropId){
 const a=s.accounts.find(x=>x.id===keepId),b=s.accounts.find(x=>x.id===dropId);
 if(!a||!b||a===b||a.type!==b.type)throw Error('Select two records for the same account and account type.');
 if((a.pid&&b.pid&&a.pid!==b.pid)||(a.sfid&&b.sfid&&a.sfid!==b.sfid))throw Error('Different active provider IDs: verify the connection before merging.');
 if((b.pid||b.sfid)&&!(a.pid||a.sfid))throw Error('Keep the linked bank record, not the manual copy.');
 const f=s.fix;
 if(f?.obls?.some(o=>o.acct===b.id&&f.obls.some(q=>q.acct===a.id&&q.due===o.due)))throw Error('Both records have obligations for the same date. Review their terms before merging.');
 if(f?.cases?.some(x=>x.acct===a.id)&&f.cases.some(x=>x.acct===b.id))throw Error('Both records have hardship cases. Review those before merging.');
 const archives=s.accountMergeHistory||(s.accountMergeHistory=[]);archives.push({kept:a.id,removed:{...b},date:new Date().toISOString()});
 for(const k of ['pid','sfid','sfConn','sfSnapshot','item','limit','apr','opened'])if(a[k]==null&&b[k]!=null)a[k]=b[k];
 if(b.fx&&(!a.fx||(!a.fx.asOf&&b.fx.asOf)||(b.fx.asOf&&a.fx.asOf&&b.fx.asOf>a.fx.asOf)))a.fx={...a.fx,...b.fx};
 for(const t of s.txns)if(t.acct===b.id)t.acct=a.id;
 for(const k of ['obls','cases','msgs'])for(const x of f?.[k]||[])if(x.acct===b.id)x.acct=a.id;
 for(const r of [s.report,...(s.reportHistory||[])])for(const t of r?.tradelines||[])if(t.accountId===b.id)t.accountId=a.id;
 s.accounts=s.accounts.filter(x=>x.id!==b.id);
 return a;
}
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
  f.push({ n: 'Card utilization', w: 'High', v: u.pct == null ? '–' : u.pct.toFixed(0) + '%', g: '–', t: u.pct == null ? 'No card with a limit yet' : `${u.pct.toFixed(0)}% of ${money(u.lim)} tracked limits used; partial estimate, not bureau utilization` });
  const m = S.credit.missed;
  const lateAccounts=S.accounts.filter(a=>['late30','late60','late90','collections','chargeoff'].includes(a.fx?.status)).length;
  const reportLate=(S.report?.tradelines||[]).filter(t=>['late30','late60','late90'].includes(t.currentStatus)||['chargeoff','collection'].includes(t.status)||/^(30|60|90|120)/.test(t.late||'')).length;
  const knownLate=Math.max(lateAccounts,reportLate);
  f.push({n:'Payment history',w:'High',v:knownLate?'Reported delinquencies':m>0?m+' late':'Unknown',g:'–',t:knownLate?'At least '+knownLate+' account(s) with reported delinquency; not a count of missed payments.':m>0?m+' late payments entered manually':'Complete payment history not verified; no grade assigned.'});
  const yrs = S.accounts.filter(a => a.opened).map(a => new Date().getFullYear() - a.opened);
  const age = yrs.length ? Math.max(...yrs) : null;
  f.push({ n: 'Account age', w: 'Medium', v: age == null ? '–' : age + ' yrs', g: '–', t: age == null ? 'No opening year set' : `Oldest account about ${age} years` });
  const types = new Set(S.accounts.filter(isDebt).map(a => a.type)).size;
  f.push({ n: 'Credit mix', w: 'Low', v: String(types), g: '–', t: types >= 2 ? 'Cards and loans' : 'One type of credit' });
  const q=S.report?.inquiriesKnown===true?S.credit.inquiries:null;
  f.push({n:'Hard inquiries',w:'Low',v:q==null?'Unknown':String(q),g:'–',t:q==null?'Import a dated report to verify inquiries.':q+' reported in the last 2 years'});
  return f;
}
const band = s => s >= 800 ? 'Exceptional' : s >= 740 ? 'Very good' : s >= 670 ? 'Good' : s >= 580 ? 'Fair' : 'Poor';

// ---------- icons ----------
const IC = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  money: 'M3 7h18v10H3z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  accounts: 'M3 7a2 2 0 0 1 2-2h13v3 M3 7v10a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-1z M16 13.5h.01',
  budgets: 'M12 3v9h9 M12 3a9 9 0 1 0 9 9',
  credit: 'M4 17a8 8 0 1 1 16 0 M12 17l4-5',
  fix: 'M14.7 6.3a4 4 0 0 0-5.4 5.1L3 17.7 6.3 21l6.3-6.3a4 4 0 0 0 5.1-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  import: 'M12 3v12 M7 10l5 5 5-5 M4 20h16',
  guide: 'M4 5a2 2 0 0 1 2-2h12v17H6a2 2 0 0 0-2 2z M4 19V5 M8 7h6',
  lock: 'M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3',
  out: 'M10 4H5v17h5 M15 8l4 4-4 4 M19 12H9',
  plus: 'M12 5v14 M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  card: 'M3 6h18v12H3z M3 10h18',
  clock: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  spark: 'M12 3v4 M12 17v4 M3 12h4 M17 12h4 M6 6l2.5 2.5 M15.5 15.5L18 18 M18 6l-2.5 2.5 M8.5 15.5L6 18',
  chart: 'M4 19V5 M4 19h16 M8 15l3-4 3 2 5-6',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  report: 'M7 3h7l5 5v13H7z M14 3v5h5 M10 13h6 M10 17h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
};
const ic = (n, s = 22) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[n] || ''}"/></svg>`;

// ---------- charts ----------
const PAL = ['#36e29b', '#1fa974', '#5aa2ff', '#ff6b5e', '#a6e22e', '#e8b339', '#9b87ff', '#8b9d93'];
function donut(data) {
  const tot = data.reduce((s, d) => s + d.v, 0); if (!tot) return '<div class="empty">No spending yet.</div>';
  let a0 = -Math.PI / 2, paths = '', leg = '';
  data.forEach((d, i) => {
    const a1 = a0 + d.v / tot * Math.PI * 2, r = 72, ri = 50, c = 90, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => [c + rr * Math.cos(a), c + rr * Math.sin(a)].map(n => n.toFixed(2)).join(' ');
    const full = d.v / tot > .999, col = PAL[i % 8];
    paths += full ? `<circle cx="90" cy="90" r="61" fill="none" stroke="${col}" stroke-width="22"/>` :
      `<path d="M${p(a0, r)} A${r} ${r} 0 ${big} 1 ${p(a1, r)} L${p(a1, ri)} A${ri} ${ri} 0 ${big} 0 ${p(a0, ri)}Z" fill="${col}" stroke="#0f1613" stroke-width="2"/>`;
    leg += `<div class="row"><div class="l"><b><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${col};margin-right:8px"></span>${esc(d.k)}</b></div><span class="num">${money(d.v)}</span></div>`;
    a0 = a1;
  });
  return `<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 180 180" width="170" height="170">${paths}<text x="90" y="87" text-anchor="middle" font-size="11" fill="#8b9d93">spent</text><text x="90" y="106" text-anchor="middle" font-size="16" font-weight="800" fill="#eef3f0">${money(tot)}</text></svg><div style="flex:1;min-width:160px">${leg}</div></div>`;
}
function trend(pts, dark) {
  if (pts.length < 2) return '<div class="empty">Log two scores to see a trend.</div>';
  const W = 520, H = 170, p = 30, lo = Math.min(...pts.map(x => x.score)) - 15, hi = Math.max(...pts.map(x => x.score)) + 15;
  const X = i => p + i * (W - p * 2) / (pts.length - 1), Y = v => H - p - (v - lo) / (hi - lo) * (H - p * 2);
  const d = pts.map((x, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x.score).toFixed(1)).join(' ');
  const line = '#36e29b', txt = '#eef3f0', bg = '#0f1613';
  const dots = pts.map((x, i) => `<circle cx="${X(i)}" cy="${Y(x.score)}" r="5" fill="${bg}" stroke="${line}" stroke-width="2.5"/><text x="${X(i)}" y="${Y(x.score) - 12}" text-anchor="middle" font-size="12" font-weight="700" fill="${txt}">${x.score}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Score history"><path d="${d}" fill="none" stroke="${line}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${dots}</svg>`;
}
function gauge(score, dark, delta) {
  const cx = 120, cy = 112, r = 86, S0 = -120, S1 = 120;
  const P = t => { const a = t * Math.PI / 180; return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; };
  const arc = (t0, t1) => { const [x0, y0] = P(t0), [x1, y1] = P(t1); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${t1 - t0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
  const f = Math.max(0, Math.min(1, (score - 300) / 550)), te = S0 + (S1 - S0) * f, [dx, dy] = P(te);
  const track = '#26332d', fg = '#36e29b', ink = '#eef3f0', mute = '#8b9d93';
  const dl = delta ? `<text x="${cx}" y="${cy - 40}" text-anchor="middle" font-size="13" font-weight="700" fill="${delta > 0 ? fg : '#ff7a70'}">${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} pts</text>` : '';
  return `<svg class="gauge" viewBox="0 0 240 190" role="img" aria-label="Credit score ${score}, ${band(score)}"><path d="${arc(S0, S1)}" fill="none" stroke="${track}" stroke-width="13" stroke-linecap="round"/><path d="${arc(S0, Math.max(S0 + .1, te))}" fill="none" stroke="${fg}" stroke-width="13" stroke-linecap="round"/><circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="9" fill="#0b1210" stroke="${fg}" stroke-width="5"/>${dl}<text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="54" font-weight="800" letter-spacing="-2" fill="${ink}">${score}</text><text x="${cx}" y="${cy + 38}" text-anchor="middle" font-size="14" font-weight="600" fill="${mute}">${band(score)}</text></svg>`;
}
const dots3 = w => { const n = /High/.test(w) ? 3 : /Medium/.test(w) ? 2 : 1; return `<span class="dots">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`; };

// ---------- views ----------
const views = {
  overview() {
    const m = curMonth(), sp = spendByCat(m), spent = Object.values(sp).reduce((a, b) => a + b, 0);
    const inc = monthTxns(m).filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const h = S.credit.history, last = h[h.length - 1], prev = h[h.length - 2], delta = last && prev ? last.score - prev.score : 0;
    const data = Object.entries(sp).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
    const assets = S.accounts.filter(a => !isDebt(a)).reduce((s, a) => s + a.balance, 0), debts = S.accounts.filter(isDebt).reduce((s, a) => s + a.balance, 0), nw = assets - debts;
    const fs = window.PB && PB.fixSummary ? PB.fixSummary() : null;
    return `${S.sample ? `<div class="banner"><span>Sample data</span><span class="tools"><button class="btn" data-act="clear">Clear</button><button class="btn ghost" data-go="import">Import</button></span></div>` : ''}
    <div class="card" style="margin-bottom:12px"><h3>Credit &amp; recovery</h3><p class="sub">Credit reports require a separate import. Bank sync does not retrieve bureau scores or credit history.</p><div class="tools"><button class="btn" data-go="report">Credit reports</button><button class="btn ghost" data-go="inbox">Financial inbox</button><button class="btn ghost" data-go="connect">Bank sync</button></div></div><div class="card hero"><div class="tools" style="justify-content:space-between"><h3 style="margin:0">Credit</h3>${last ? `<span class="chip">${band(last.score)}</span>` : ''}</div>
      ${last ? gauge(last.score, true, delta) : `<div class="empty">No score yet<div style="margin-top:12px"><button class="btn" data-go="credit">View credit &amp; import</button></div></div>`}
      <div class="stat2"><div><span>Net worth</span><b class="num ${nw < 0 ? 'neg' : ''}">${money(nw)}</b></div><div><span>Total debt</span><b class="num">${money(debts)}</b></div></div></div>
    ${fs ? `<div class="kpis" style="margin-top:12px"><button class="kpi ${fs.urgent ? 'hot' : ''}" data-go="fix"><span>Urgent</span><b class="num">${fs.urgent}</b></button><button class="kpi" data-go="fix"><span>Due in 7 days</span><b class="num">${money(fs.due7)}</b></button><button class="kpi" data-go="fix"><span>Offers</span><b class="num">${fs.offers}</b></button></div>` : ''}
    <div class="card" style="margin-top:12px"><h3>This month</h3><div class="split"><div><span>Income</span><b class="num pos">${money(inc)}</b></div><div><span>Spent</span><b class="num">${money(spent)}</b></div><div><span>Left</span><b class="num ${inc - spent < 0 ? 'neg' : ''}">${money(inc - spent)}</b></div></div></div>
    <div class="card"><h3>Spending</h3>${donut(data)}</div>
    <div class="card"><h3>Activity <button class="link" data-go="money">See all</button></h3>${S.txns.slice(0, 5).map(txnRow).join('') || '<div class="empty">No transactions yet.</div>'}</div>`;
  },
  money() {
    const q = (ui.q || '').toLowerCase(), c = ui.cat || '';
    const list = S.txns.filter(t => (!q || t.desc.toLowerCase().includes(q)) && (!c || t.cat === c));
    return `<div class="pagehead"><h1>Money</h1><div class="tools"><button class="btn" data-act="addTxn">Add</button></div></div>
    <div class="tools" style="margin-bottom:12px"><input id="q" placeholder="Search" value="${esc(ui.q || '')}" aria-label="Search"><select id="cf" aria-label="Category"><option value="">All categories</option>${CATS.map(x => `<option ${x === c ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
    <div class="card">${list.slice(0, 200).map(txnRow).join('') || '<div class="empty">Nothing matches.</div>'}</div>`;
  },
  budgets() {
    const sp = spendByCat(curMonth());
    const rows = Object.entries(S.budgets).map(([k, lim]) => {
      const s = sp[k] || 0, p = Math.min(100, s / lim * 100), cls = s > lim ? 'over' : p > 80 ? 'warn' : '';
      return `<div style="padding:12px 0;border-top:1px solid var(--line)"><div class="row" style="border:0;padding:0 0 8px"><div class="l"><b>${esc(k)}</b></div><span class="num ${s > lim ? 'neg' : ''}">${money(s)} of ${money(lim)}</span><button class="x" data-act="delBudget" data-k="${esc(k)}" aria-label="Remove">×</button></div><div class="bar ${cls}"><i style="width:${p}%"></i></div><div class="sub" style="margin-top:5px">${s > lim ? money(s - lim) + ' over' : money(lim - s) + ' left'}</div></div>`;
    }).join('');
    const goals = S.goals.map(g => { const p = Math.min(100, g.saved / g.target * 100); return `<div style="padding:12px 0;border-top:1px solid var(--line)"><div class="row" style="border:0;padding:0 0 8px"><div class="l"><b>${esc(g.name)}</b></div><span class="num">${money(g.saved)} of ${money(g.target)}</span><button class="x" data-act="delGoal" data-id="${g.id}" aria-label="Remove">×</button></div><div class="bar"><i style="width:${p}%"></i></div><div style="margin-top:8px"><button class="link" data-act="fundGoal" data-id="${g.id}">Add to goal</button></div></div>`; }).join('');
    return `<div class="pagehead"><h1>Budgets</h1><span class="sub">${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' })}</span></div>
    <div class="grid g2"><div class="card"><h3>Limits <button class="link" data-act="addBudget">Add</button></h3>${rows || '<div class="empty">No limits yet.</div>'}</div>
    <div class="card"><h3>Goals <button class="link" data-act="addGoal">Add</button></h3>${goals || '<div class="empty">No goals yet.</div>'}</div></div>`;
  },
  accounts() {
    const grp = (t, title) => { const l = S.accounts.filter(a => t.includes(a.type)); if (!l.length) return ''; return `<div class="card" style="margin-bottom:14px"><h3>${title}</h3>${l.map(a => `<div class="row"><span class="av" style="background:${isDebt(a) ? 'var(--clay2)' : 'var(--green2)'};color:${isDebt(a) ? 'var(--clay)' : 'var(--green)'}">${ic(isDebt(a) ? 'card' : 'accounts', 20)}</span><div class="l"><b>${esc(a.name)}</b><span>${a.type}${a.limit ? ' · limit ' + money(a.limit) : ''}${a.apr ? ' · ' + a.apr + '% APR' : ''}</span>${PB.balanceSourceDetails?`<span class="sub">${esc(PB.balanceSourceDetails(a))}</span>`:''}</div><span class="num ${isDebt(a) ? 'neg' : ''}">${money(a.balance, 2)}</span><button class="x" data-act="editAcct" data-id="${a.id}" aria-label="Edit">✎</button></div>`).join('')}</div>`; };
    return `<div class="pagehead"><h1>Accounts</h1><div class="tools"><button class="btn ghost" data-go="connect">Connect</button><button class="btn" data-act="addAcct">Add</button></div></div>
    <div class="card" style="margin-bottom:12px"><h3>Repair account records</h3><p class="sub">If a linked account and an imported account are the same, combine them without adding their balances. Keep the linked record. Review bank freshness before relying on totals.</p><button class="btn" data-act="mergeAccounts">Merge duplicate accounts</button> <button class="btn ghost" data-go="report">Import credit history</button></div>${grp(['checking', 'savings', 'invest'], 'Cash and savings')}${grp(['credit'], 'Credit cards')}${grp(['loan'], 'Loans') || ''}
    ${S.accounts.length ? '' : '<div class="card empty">No accounts yet.</div>'}`;
  },
  credit() {
    const h = S.credit.history, last = h[h.length - 1], prev = h[h.length - 2], f = creditFactors(), u = utilization();
    const delta = last && prev ? last.score - prev.score : 0;
    return `<div class="pagehead"><h1>Credit</h1><div class="tools"><button class="btn ghost" data-go="report">Import credit report</button><button class="btn" data-act="logScore">Log score</button></div></div>
    ${(() => { const d = last ? Math.floor((Date.now() - new Date(last.date + 'T00:00:00')) / 86400000) : null; return d == null || d > 30 ? `<div class="banner"><span>${last ? 'Last score logged ' + d + ' days ago.' : 'No score logged yet.'}</span><button class="link" data-go="report">Import report</button></div>` : ''; })()}
    <div class="grid g2"><div class="card hero"><h3>Score</h3>${last ? gauge(last.score, true, delta) + `<div class="sub" style="text-align:center">${last.date}</div>` : '<div class="empty">No score yet.</div>'}</div>
    <div class="card"><h3>History</h3>${trend(h.slice(-8), true)}</div></div>
    <div class="sec"><h2>Factors</h2><button class="link" data-act="creditFacts">Edit</button></div>
    <div class="card">${f.map(x => `<div class="factor"><div class="grade ${'AB'.includes(x.g) ? 'pos' : 'CDF'.includes(x.g) ? 'neg' : ''}">${x.g}</div><b>${x.n} <span class="sub">· ${x.w} impact</span></b><span class="sub" style="grid-column:2">${x.t}</span></div>`).join('')}</div>
    <div class="card" style="margin-top:14px"><h3>Utilization</h3>${u.pct == null ? '<div class="empty">Add a card with a limit.</div>' : `<label for="pay">Pay down <b id="payv">$0</b></label><input type="range" id="pay" min="0" max="${Math.round(u.bal)}" step="10" value="0"><div class="num" style="margin-top:8px">Utilization: <b id="payu">${u.pct.toFixed(0)}%</b></div>`}</div>`;
  },
};
const CATCOL = { Groceries: ['rgba(54,226,155,.14)', '#36e29b'], Dining: ['rgba(255,170,90,.14)', '#ffaa5a'], Transport: ['rgba(90,162,255,.14)', '#5aa2ff'], Home: ['rgba(155,135,255,.14)', '#9b87ff'], Utilities: ['rgba(232,179,57,.14)', '#e8b339'], Health: ['rgba(255,107,94,.14)', '#ff6b5e'], Shopping: ['rgba(240,120,220,.14)', '#f078dc'], Fun: ['rgba(166,226,46,.14)', '#a6e22e'], Travel: ['rgba(80,210,220,.14)', '#50d2dc'], Income: ['#36e29b', '#070b09'], Other: ['rgba(255,255,255,.07)', '#8b9d93'] };
const shortDate = d => { const t = new Date(d + 'T00:00:00'); return isNaN(t) ? d : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
function txnRow(t) { const a = acct(t.acct), c = CATCOL[t.cat] || CATCOL.Other; return `<div class="row"><span class="av" style="background:${c[0]};color:${c[1]}">${esc((t.desc || '?')[0].toUpperCase())}</span><div class="l"><b>${esc(t.desc)}</b><span>${shortDate(t.date)} · ${esc(t.cat)}</span></div><span class="num ${t.amount > 0 ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${money(t.amount, 2)}</span><button class="x" data-act="delTxn" data-id="${t.id}" aria-label="Delete">×</button></div>`; }

// ---------- shell ----------
const NAV = [['overview', 'Home', 'home'], ['money', 'Money', 'money'], ['budgets', 'Budgets', 'budgets'], ['accounts', 'Accounts', 'accounts'], ['fix', 'Fix', 'fix'], ['credit', 'Credit', 'credit'], ['connect', 'Connect', 'link'], ['report', 'Report', 'report'], ['alerts', 'Alerts', 'report'], ['inbox', 'Inbox', 'report'], ['import', 'Import', 'import'], ['guide', 'Guide', 'guide']];
const BAR = ['overview', 'money', 'accounts', 'credit', 'fix'], MORE = ['budgets', 'report', 'alerts', 'inbox', 'connect', 'import', 'guide'];
const routeOf = () => { const t = (location.hash || '#overview').replace(/^#\/?/, '').split('?')[0]; return NAV.some(n => n[0] === t) ? t : 'overview'; };
const ui = { tab: routeOf(), more: false };
function render() {
  const v = views[ui.tab] || views.overview;
  $('#nav').innerHTML = NAV.map(([k, n, i]) => `<button data-go="${k}" ${k === ui.tab ? 'aria-current="page"' : ''}>${ic(i, 17)}${n}</button>`).join('');
  const bar = BAR.map(k => { const n = NAV.find(x => x[0] === k); return `<button data-go="${k}" ${k === ui.tab ? 'aria-current="page"' : ''}><span class="i">${ic(n[2], 21)}</span>${n[1]}</button>`; });
  bar.push(`<button data-act="openMore" ${MORE.includes(ui.tab) || ui.more ? 'aria-current="page"' : ''}><span class="i">${ic('more', 21)}</span>More</button>`);
  $('#tabbar').innerHTML = bar.join('');
  $('#view').innerHTML = v();
  const sh = $('#sheet');
  if (ui.more) {
    const items = MORE.map(k => { const n = NAV.find(x => x[0] === k); return `<button class="q" data-go="${k}"><span class="c">${ic(n[2])}</span>${n[1]}</button>`; }).concat([`<button class="q" data-act="lockNow"><span class="c">${ic('lock')}</span>Lock</button>`, `<button class="q" data-act="signOutNow"><span class="c">${ic('out')}</span>Sign out</button>`]);
    sh.hidden = false; sh.innerHTML = `<div class="pane"><div class="grab"></div><div class="sgrid">${items.join('')}</div><div class="sub" style="padding:12px;text-align:center">Pocketbook v17 · <button class="link" data-act="checkUpdate">Check for update</button></div></div>`;
  } else { sh.hidden = true; sh.innerHTML = ''; }
  document.title = (NAV.find(n => n[0] === ui.tab) || [0, 'Home'])[1] + ' · Pocketbook';
  const q = $('#q'); if (q) q.oninput = e => { ui.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  const cf = $('#cf'); if (cf) cf.onchange = e => { ui.cat = e.target.value; render(); };
  if (window.PB && PB.afterRender) PB.afterRender();
  const pay = $('#pay'); if (pay) { const u = utilization(); pay.oninput = () => { const v = +pay.value; $('#payv').textContent = money(v); $('#payu').textContent = Math.max(0, (u.bal - v) / u.lim * 100).toFixed(0) + '%'; }; }
}
const go = t => { ui.more = false; ui.fixAcct = null; if (ui.tab !== t || routeOf() !== t) history.pushState(null, '', '#' + t); ui.tab = t; render(); scrollTo(0, 0); };
addEventListener('popstate', () => { ui.more = false; ui.fixAcct = null; ui.tab = routeOf(); render(); scrollTo(0, 0); });
addEventListener('keydown', e => { if (e.key === 'Escape' && ui.more) { ui.more = false; render(); } });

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
  mergeAccounts(){
    const opts=[{v:'',t:'Choose account'},...S.accounts.map(a=>({v:a.id,t:a.name+' | '+a.type+' | '+money(a.balance,2)+' | '+(a.pid||a.sfid?'Linked':'Manual/imported')}))];
    ask('Merge only verified duplicate accounts',[{n:'keep',l:'Keep this account and its balance',opts},{n:'drop',l:'Merge this duplicate into the kept account',opts},{n:'verified',l:'Are these the same real account?',opts:[{v:'no',t:'Not sure'},{v:'yes',t:'Yes, verified'}]}],v=>{
      if(v.verified!=='yes')return false;
      try{mergeAccounts(S,v.keep,v.drop);save();render();}catch(e){alert(e.message);return false;}
    });
  },
  openMore() { ui.more = true; render(); },
  async checkUpdate() { if(!navigator.onLine){alert('Connect to the internet to check for updates.');return;} try{const r=await navigator.serviceWorker?.getRegistration();if(r)await r.update();}catch(e){} location.reload(); },
  lockNow() { ui.more = false; if (window.PB && PB.lock) PB.lock(); },
  signOutNow() { ui.more = false; if (window.PB && PB.signOut) PB.signOut(); },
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
  editAcct(el) { const a=acct(el.dataset.id);if(!a)return;ask('Edit '+esc(a.name),[{n:'type',l:'Account type',opts:['checking','savings','invest','credit','loan'],v:a.type},{n:'balance',l:'Balance (debt owed is positive)',t:'number',v:a.balance},{n:'limit',l:'Credit limit (cards only)',t:'number',v:a.limit}],v=>{if(!Number.isFinite(v.balance))return false;const changed=a.type!==v.type;a.type=v.type;if(changed){a.userTypeLocked=true;a.typeLocked=true;a.balanceAvailable=null;}a.balance=isDebt(a)?Math.abs(v.balance):v.balance;if(changed&&typeof a.raw==='number')a.raw=isDebt(a)?-a.balance:a.balance;if(a.type==='credit'&&v.limit>0)a.limit=v.limit;save();render();}); },
  addBudget() { ask('Monthly limit', [{ n: 'cat', l: 'Category', opts: CATS.filter(c => c !== 'Income') }, { n: 'lim', l: 'Limit per month', t: 'number' }], v => { if (!(v.lim > 0)) return false; S.budgets[v.cat] = v.lim; save(); render(); }); },
  delBudget(el) { delete S.budgets[el.dataset.k]; save(); render(); },
  addGoal() { ask('New goal', [{ n: 'name', l: 'Name' }, { n: 'target', l: 'Target amount', t: 'number' }, { n: 'saved', l: 'Saved so far', t: 'number', v: 0 }], v => { if (!v.name || !(v.target > 0)) return false; S.goals.push({ id: uid(), name: v.name, target: v.target, saved: v.saved || 0 }); save(); render(); }); },
  delGoal(el) { S.goals = S.goals.filter(g => g.id !== el.dataset.id); save(); render(); },
  fundGoal(el) { const g = S.goals.find(x => x.id === el.dataset.id); ask('Add to ' + esc(g.name), [{ n: 'amt', l: 'Amount', t: 'number' }], v => { if (!(v.amt > 0)) return false; g.saved += v.amt; save(); render(); }); },
  logScore() { ask('Log credit score', [{ n: 'score', l: 'Score (300–850)', t: 'number' }, { n: 'date', l: 'Date', t: 'date', v: today() }], v => { if (!(v.score >= 300 && v.score <= 850)) return false; S.credit.history.push({ date: v.date, score: Math.round(v.score) }); S.credit.history.sort((a, b) => a.date.localeCompare(b.date)); save(); render(); }); },
  creditFacts() { ask('Credit details', [{ n: 'missed', l: 'Late payments on record', t: 'number', v: S.credit.missed }, { n: 'inq', l: 'Hard inquiries, last 2 years', t: 'number', v: S.credit.inquiries }], v => { S.credit.missed = Math.max(0, v.missed || 0); S.credit.inquiries = Math.max(0, v.inq || 0); save(); render(); }); },
};
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') { ui.more = false; return render(); }
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) actions[a.dataset.act](a);
});
window.PB = { mergeAccounts, repairAccountTypes, knownCardName, S: () => S, setS: v => { S = v; }, blank, sample, save, render, ask, money, esc, uid, today, isDebt, acct, $, ui, views, actions, NAV, dlg, form, go, ic, gauge, trend, band, creditFactors, CATS, parseCsv, guess, netWorth, utilization, curMonth };
render();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>{r.update().catch(()=>{});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')r.update().catch(()=>{});});}).catch(()=>{});
})();
