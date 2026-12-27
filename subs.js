/* Finds charges that repeat each month from the transactions already in the vault.
   Nothing leaves the browser: this only reads S.txns. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const DAY = 864e5, BILLS = ['Home', 'Utilities', 'Transport', 'Health'], SKIP = ['Income', 'Groceries', 'Dining'];
const t = d => Date.parse(d + 'T00:00:00Z');
// "NETFLIX.COM 0423 CA" and "Netflix.com 0523 CA" are one merchant: drop store numbers, dates and codes.
const nameKey = s => String(s || '').toLowerCase().replace(/\b(pos|ach|debit|card|purchase|recurring|payment|autopay|pmt)\b/g, ' ').replace(/[#*]?\w*\d\w*/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
const mid = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
function find(txns, now) {
  const groups = new Map();
  for (const x of txns || []) {
    if (!(x.amount < 0) || SKIP.includes(x.cat)) continue;
    const k = nameKey(x.desc); if (!k) continue;
    if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x);
  }
  const out = [];
  for (const list of groups.values()) {
    const l = list.sort((a, b) => a.date.localeCompare(b.date));
    if (l.length < 3) continue;
    const gaps = l.slice(1).map((x, i) => (t(x.date) - t(l[i].date)) / DAY), gap = mid(gaps);
    const every = gap >= 26 && gap <= 35 ? { word: 'month', n: 12, days: 31 } : gap >= 6 && gap <= 8 ? { word: 'week', n: 52, days: 7 } : null;
    if (!every || gaps.filter(g => Math.abs(g - gap) <= (every.n === 12 ? 6 : 2)).length < gaps.length * 0.7) continue;
    const amts = l.map(x => -x.amount), m = mid(amts), last = l[l.length - 1], price = -last.amount, prev = -l[l.length - 2].amount;
    const bill = BILLS.includes(last.cat);
    if (amts.filter(a => Math.abs(a - m) <= m * (bill ? 0.35 : 0.2)).length < amts.length * 0.7) continue;
    if ((now - t(last.date)) / DAY > every.days * 1.6) continue; // stopped
    out.push({ name: last.desc, cat: last.cat, price, every: every.word, year: price * every.n, last: last.date, up: price - prev > 0.5 ? price - prev : 0, bill });
  }
  return out.sort((a, b) => b.year - a.year);
}
PB.subs = { find, nameKey };
if (!PB.views || !PB.views.money) return;
const { esc, money } = PB, base = PB.views.money;
const row = r => `<div class="row"><div class="l wrap"><b>${esc(r.name)}</b><span>${money(r.price, 2)} a ${r.every}${r.up ? `, up ${money(r.up, 2)} since last time` : ''}</span></div><span class="num">${money(r.year)}<small class="sub"> a year</small></span></div>`;
PB.views.money = () => {
  const all = find(PB.S().txns, Date.now()), subs = all.filter(r => !r.bill), bills = all.filter(r => r.bill), sum = a => a.reduce((n, r) => n + r.year, 0);
  const html = base();
  if (PB.ui.q || PB.ui.cat) return html;
  const card = `<div class="card" style="margin-bottom:12px"><h3>Subscriptions${subs.length ? ` <span class="num">${money(sum(subs))} a year</span>` : ''}</h3>${subs.length ? subs.map(row).join('') + '<p class="sub" style="margin:10px 0 0">Charges that repeat for about the same amount. Check anything you don’t recognize or use.</p>' : '<div class="empty">None found yet. It takes three charges from the same place to spot one.</div>'}${bills.length ? `<details style="margin-top:12px"><summary>Regular bills: ${money(sum(bills))} a year</summary>${bills.map(row).join('')}</details>` : ''}</div>`;
  return html.replace('<div class="card">', card + '<div class="card">');
};
})();
