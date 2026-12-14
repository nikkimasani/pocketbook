/* Fix: recovery center. Rules are plain deterministic code; nothing is sent anywhere. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const { $, esc, money, uid, today, isDebt, ui, views, actions, dlg, form } = PB;
const S = () => PB.S();
const acct = id => S().accounts.find(a => a.id === id);
const F = () => { const s = S(); if (!s.fix) s.fix = { cases: [], obls: [], pays: [], plan: null, snooze: {}, audit: [], msgs: [] }; return s.fix; };
const save = () => PB.save();
const log = m => { const f = F(); f.audit.unshift({ ts: new Date().toISOString(), m }); f.audit.length = Math.min(f.audit.length, 200); };
const dayDiff = d => Math.round((new Date(d + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5);
const nz = v => (typeof v === 'number' && !isNaN(v)) ? v : null;
const amt = v => v == null ? 'Unknown' : money(v, 2);
const fmtD = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Not set';
const debts = () => S().accounts.filter(isDebt);
const findCase = id => F().cases.find(c => c.acct === id);
const getCase = id => findCase(id) || (F().cases.push({ id: uid(), acct: id, state: 'not_contacted', review: null, events: [], offers: [] }), findCase(id));
const STAT = { current: 'Current', late30: '30 days late', late60: '60 days late', late90: '90+ days late', collections: 'In collections', chargeoff: 'Charged off' };
const CODE = { CASH_SHORTFALL: 'Cash shortfall', PAYMENT_AT_RISK: 'Payment at risk', DELINQUENCY: 'Past due', PROTECT_CURRENT: 'Protect a current account', ARRANGEMENT_EXPIRING: 'Arrangement ending', PAYMENT_UNVERIFIED: 'Payment not yet verified', REVIEW_OFFER: 'Offer to review', OVER_LIMIT: 'Over limit', VERIFY_DEBT: 'Verify this debt', RECONCILE_DATA: 'Numbers disagree' };
const SEV = ['Critical', 'Urgent', 'High', 'Medium'];
const BUCKET = { attn: 'Needs attention', wait: 'Waiting', prog: 'In progress', done: 'Dismissed' };

// ---------- obligations and payments ----------
const obls = id => F().obls.filter(o => o.acct === id).sort((a, b) => b.due.localeCompare(a.due));
const curObl = id => obls(id)[0] || null;
const needed = o => o.required != null ? o.required : o.statement;
const cents=x=>Math.round(x*100);
const confirmedLegacy=t=>/\b(?:payment confirmed posted|payment posted|payment.*confirmed posted)\b/i.test(t.desc||'');
function reconcileLegacy(){const f=F();let n=0;for(const o of f.obls){if(!acct(o.acct)||!isDebt(acct(o.acct))||payState(o)==='posted'||!(needed(o)>0))continue;const matches=S().txns.filter(t=>t.acct===o.acct&&t.date===o.due&&t.amount<0&&cents(-t.amount)===cents(needed(o))&&confirmedLegacy(t)&&!f.pays.some(p=>p.txnId===t.id));if(matches.length!==1||f.obls.filter(q=>q.acct===o.acct&&q.due===o.due).length!==1)continue;const t=matches[0],amount=-t.amount,key=o.id+'|'+amount+'|'+t.date;const prev=f.pays.filter(p=>p.key===key).pop();if(prev&&prev.state!=='submitted')continue;f.pays.push({id:uid(),obl:o.id,amount,date:t.date,state:'posted',key,txnId:t.id,source:'explicit posted import',ts:Date.now()});n++;}return n;}
function fulfillOffers(){let n=0;for(const o of F().obls){if(payState(o)!=='posted'||o.required==null)continue;const cs=findCase(o.acct);if(!cs)continue;let offers=cs.offers.filter(x=>x.type==='one_time_reduced'&&['received','accepted'].includes(x.state)&&(x.id===o.offer||(!x.end||x.end===o.due)&&cents(x.today??x.inst)===cents(o.required)));if(offers.length===1){const x=offers[0];x.state='fulfilled';x.end=o.due;x.initialIncluded=true;o.offer=x.id;cs.state='fulfilled';n++;}}return n;}
function repairPayments(){const n=reconcileLegacy()+fulfillOffers();if(n)save();return n;}
function payTotals(o) {
  const last = {};
  F().pays.filter(p => p.obl === o.id).forEach(p => { last[p.key] = p; });
  let posted = 0, submitted = 0, failed = 0;
  Object.values(last).forEach(p => { if (p.state === 'posted') posted += p.amount; else if (p.state === 'submitted') submitted += p.amount; else failed += 1; });
  return { posted, submitted, failed };
}
function payState(o) {
  const t = payTotals(o), n = needed(o);
  if (n != null && Math.round(t.posted * 100) >= Math.round(n * 100) && n >= 0) return 'posted';
  if (t.posted > 0 || t.submitted > 0) return 'submitted';
  if (t.failed) return 'failed';
  return 'none';
}

// ---------- planner math (cents) ----------
function planCalc(p) {
  const c = x => Math.round((x || 0) * 100);
  const inc4 = c(p.weekly) * 4, annual = c(p.weekly) * 52, avg = Math.round(annual / 12);
  const parts = { essentials: c(p.essentials), reserve: c(p.reserve), debt: c(p.debt), safety: c(p.safety) };
  const spent = parts.essentials + parts.reserve + parts.debt + parts.safety;
  return { inc4, annual, avg, parts, left: inc4 - spent, weeklyIncome: c(p.weekly) };
}

// ---------- rules ----------
function issues() {
  repairPayments(); const out = [], add = o => out.push(o), f = F();
  if (f.plan) { const c = planCalc(f.plan); if (c.left < 0) add({ key: 'plan:CASH_SHORTFALL', code: 'CASH_SHORTFALL', sev: 0, bucket: 'attn', title: 'Planned costs are higher than four weeks of pay', why: `The plan is short ${money(-c.left / 100, 2)} a month.`, next: 'Protect essentials first, then talk to your creditors or a nonprofit credit counselor. Do not rely on this plan until it balances.' }); }
  debts().forEach(a => {
    const fx = a.fx || {}, st = fx.status || 'current', cs = findCase(a.id), ob = curObl(a.id);
    const accepted = cs && cs.offers.find(o => o.state === 'accepted' && (!o.end || dayDiff(o.end)>=0));
    const base = { acct: a.id };
    if (['late30', 'late60', 'late90'].includes(st) && !accepted && !(ob&&payState(ob)==='posted')) add({ ...base, key: `${a.id}:DELINQUENCY`, code: 'DELINQUENCY', sev: 1, bucket: 'attn', title: `${a.name} is past due`, why: `${STAT[st]}${fx.pastDue != null ? ', past due ' + money(fx.pastDue, 2) : ''}. No accepted arrangement on file.`, ev: fx.asOf ? 'Reported ' + fmtD(fx.asOf) : 'No report date', next: 'Ask for hardship help, or fund the required payment. Confirm the real status on your latest statement.' });
    if ((st === 'collections' || st === 'chargeoff') && !fx.verified) add({ ...base, key: `${a.id}:VERIFY_DEBT`, code: 'VERIFY_DEBT', sev: 2, bucket: 'attn', title: `Verify ${a.name}`, why: `${STAT[st]}. Owner, original creditor and any duplicate are not confirmed.`, ev: fx.asOf ? 'Reported ' + fmtD(fx.asOf) : '', next: 'Confirm who owns it and whether it duplicates another entry before you commit money. Check any legal deadlines.' });
    if (ob) {
      if(payState(ob)==='posted'&&['late30','late60','late90'].includes(st))add({...base,key:a.id+':NEXT_CYCLE:'+ob.due,code:'ARRANGEMENT_EXPIRING',sev:3,bucket:'prog',title:a.name+': cycle paid',why:'The recorded obligation is fulfilled. Older bureau delinquency is historical.',next:'Check the next statement for any remaining past-due balance or new required payment. Do not repeat this payment.'});
      const d = dayDiff(ob.due), ps = payState(ob), n = needed(ob);
      if ((ps === 'none' || ps === 'failed') && d <= 7) add({ ...base, key: `${a.id}:PAYMENT_AT_RISK:${ob.due}`, code: 'PAYMENT_AT_RISK', sev: 1, bucket: 'attn', title: `${a.name}: ${amt(n)} ${d < 0 ? 'was due ' + fmtD(ob.due) : d === 0 ? 'is due today' : 'due in ' + d + ' day' + (d > 1 ? 's' : '')}`, why: ps === 'failed' ? 'The last payment attempt failed.' : 'No payment logged yet.', ev: ob.source === 'offer' ? 'Amount comes from an approved arrangement' : 'Amount comes from the statement', next: 'Confirm the amount, the due date and which account funds it.' });
      if (ps === 'none' && st === 'current' && d > 7 && d <= 14) add({ ...base, key: `${a.id}:PROTECT_CURRENT:${ob.due}`, code: 'PROTECT_CURRENT', sev: 2, bucket: 'prog', title: `Protect ${a.name}`, why: `A current account with ${amt(n)} due ${fmtD(ob.due)}.`, next: 'Fund this before optional extra payments elsewhere.' });
      if (ps === 'submitted') add({ ...base, key: `${a.id}:PAYMENT_UNVERIFIED:${ob.due}`, code: 'PAYMENT_UNVERIFIED', sev: d <= 0 ? 2 : 3, bucket: 'wait', title: `Confirm the ${a.name} payment posted`, why: 'Submitted is not the same as posted. The account is not marked current.', next: 'Check the effective date on your statement or app. Do not pay twice.' });
    }
    cs && cs.offers.forEach(o => {
      if (o.state === 'received') add({ ...base, key: `${a.id}:REVIEW_OFFER:${o.id}`, code: 'REVIEW_OFFER', sev: 2, bucket: 'prog', title: `${a.name}: review the ${o.type.replace(/_/g, ' ')} offer`, why: 'An offer is not an agreement until you accept it with the creditor.', ev: o.due ? 'Enrollment deadline ' + fmtD(o.due) : '', next: 'Compare it with other offers, then accept or reject it here after you act with the creditor.' });
      if (o.state === 'accepted' && o.end) { const d = dayDiff(o.end); if (d <= 14) add({ ...base, key: `${a.id}:ARRANGEMENT_EXPIRING:${o.id}`, code: 'ARRANGEMENT_EXPIRING', sev: 2, bucket: 'prog', title: `${a.name}: arrangement ${d < 0 ? 'ended' : 'ends'} ${fmtD(o.end)}`, why: 'Terms do not roll over on their own.', next: 'Ask for next-cycle help before the next due date.' }); }
    });
    if (a.type === 'credit' && a.limit && a.balance > a.limit) add({ ...base, key: `${a.id}:OVER_LIMIT`, code: 'OVER_LIMIT', sev: 3, bucket: 'prog', title: `${a.name} is over its limit`, why: `Balance is ${money(a.balance - a.limit, 2)} above the limit.`, next: 'Check for fees and interest. No score change is promised.' });
    if (fx.bureau != null && Math.abs(fx.bureau - a.balance) > 1) add({ ...base, key: `${a.id}:RECONCILE_DATA`, code: 'RECONCILE_DATA', sev: 3, bucket: 'prog', title: `${a.name}: two balances disagree`, why: `Bureau-reported ${money(fx.bureau, 2)} vs entered ${money(a.balance, 2)}. Both are kept.`, ev: fx.asOf ? 'Report from ' + fmtD(fx.asOf) : '', next: 'Use your latest statement as the live figure. Bureau data can be weeks old.' });
  });
  out.forEach(i => { const z = f.snooze[i.key]; if (z) { i.bucket = 'done'; i.reason = z.reason; } });
  return out.sort((a, b) => a.sev - b.sev);
}

// ---------- seed (made-up sample only) ----------
function seed() {
  const s = S(); if (!s.sample || s.fixSeeded) return; s.fixSeeded = true;
  const plus = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  s.accounts.push(
    { id: 'f1', name: 'Sample Card B', type: 'credit', balance: 2140, limit: 2000, apr: 29.9, opened: new Date().getFullYear() - 3, fx: { status: 'late60', pastDue: 210, bureau: 2050, asOf: plus(-9), verified: true } },
    { id: 'f2', name: 'Sample Collections Co', type: 'loan', balance: 900, fx: { status: 'collections', pastDue: 900, bureau: 900, asOf: plus(-9), verified: false } });
  const f = F();
  const c = getCase('f1'); c.state = 'accepted'; c.review = plus(20);
  c.events.push({ id: uid(), date: plus(-6), type: 'requested', note: 'Asked for hardship help' }, { id: uid(), date: plus(-5), type: 'denied', note: 'Declined this cycle' }, { id: uid(), date: plus(-3), type: 'accepted', note: 'Approved a one-time reduced payment in writing' });
  c.offers.push({ id: 'o1', type: 'one_time_reduced', state: 'accepted', today: 25, inst: null, freq: null, count: 1, apr: null, post: null, fee: null, due: null, start: plus(-3), end: plus(3), recurring: false, note: 'Sample' });
  c.offers.push({ id: 'o2', type: 'fixed_payment', state: 'received', today: 15, inst: 15, freq: 'monthly', count: 6, apr: 6, post: null, fee: null, due: plus(6), start: null, end: null, recurring: true, note: 'Sample, not accepted' });
  f.obls.push({ id: 'b1', acct: 'f1', due: plus(3), statement: 120, required: 25, source: 'offer', offer: 'o1' }, { id: 'b2', acct: 'a3', due: plus(10), statement: 35, required: null, source: 'statement', offer: null });
  f.pays.push({ id: uid(), obl: 'b1', amount: 25, date: plus(-1), state: 'submitted', ref: '1234', key: 'b1|25|' + plus(-1), ts: Date.now() });
  f.plan = { weekly: 1500, essentials: 2400, reserve: 150, debt: 1400, safety: 800, confirmed: false };
  log('Sample data loaded');
}

// ---------- views ----------
const SUBS = [['issues', 'Issues'], ['plan', 'Plan'], ['offers', 'Offers'], ['log', 'Activity'], ['settings', 'Privacy']];
function chips() { return `<div class="chips" role="group" aria-label="Fix sections">${SUBS.map(([k, n]) => `<button data-act="fxSub" data-k="${k}" aria-pressed="${(ui.fixSub || 'issues') === k}">${n}</button>`).join('')}</div>`; }
function issueCard(i) {
  const done = i.bucket === 'done';
  return `<article class="issue s${i.sev}"><div class="meta">${SEV[i.sev]} · ${CODE[i.code]}</div><h3>${esc(i.title)}</h3><p>${esc(i.why)}</p>${i.ev ? `<p class="note">${esc(i.ev)}</p>` : ''}<p><b>Next:</b> ${esc(i.next)}</p>${done ? `<p class="note">Dismissed: ${esc(i.reason)}</p>` : ''}<div class="tools" style="margin-top:6px">${i.acct ? `<button class="btn" data-act="fxOpen" data-id="${i.acct}">Open account</button>${i.code==='PAYMENT_AT_RISK'||i.code==='PAYMENT_UNVERIFIED'?`<button class="btn ghost" data-act="fxAlreadyPaid" data-id="${i.acct}">Already paid</button>`:''}` : `<button class="btn" data-act="fxSub" data-k="plan">Open plan</button>`}<button class="btn ghost" data-act="${done ? 'fxReopen' : 'fxSnooze'}" data-key="${esc(i.key)}">${done ? 'Reopen' : 'Dismiss'}</button></div></article>`;
}
function fixHome() {
  const all = issues(), live = all.filter(i => i.bucket !== 'done');
  const urgent = live.filter(i => i.sev <= 1).length;
  const accepted = F().cases.reduce((n, c) => n + c.offers.filter(o => o.state === 'accepted').length, 0);
  const waiting = F().cases.reduce((n, c) => n + c.offers.filter(o => o.state === 'received').length, 0);
  let due7 = 0, unk = 0, sub = 0, post = 0;
  debts().forEach(a => { const o = curObl(a.id); if (!o) return; const ps = payState(o), d = dayDiff(o.due); if (ps === 'submitted') sub++; if (ps === 'posted') post++; if (ps !== 'posted' && d <= 7 && d >= -30) { const n = needed(o); if (n == null) unk++; else due7 += remaining(o); } });
  const g = ['attn', 'wait', 'prog', 'done'].map(b => { const l = all.filter(i => i.bucket === b); return l.length ? `<h2 style="margin:18px 0 10px">${BUCKET[b]} <span class="sub">(${l.length})</span></h2>${l.map(issueCard).join('')}` : ''; }).join('');
  return `<div class="kpis"><div class="kpi ${urgent ? 'hot' : ''}" style="cursor:default"><span>Urgent</span><b class="num">${urgent}</b></div>
  <div class="kpi" style="cursor:default"><span>Due in 7 days</span><b class="num">${money(due7)}</b>${unk ? `<span style="margin:4px 0 0">${unk} unknown</span>` : ''}</div>
  <div class="kpi" style="cursor:default"><span>Offers</span><b class="num">${waiting}</b>${accepted ? `<span style="margin:4px 0 0">${accepted} accepted</span>` : ''}</div></div>
  ${g || '<div class="card empty">Nothing needs attention.</div>'}
  <div class="card" style="margin-top:14px"><h3>Debt accounts</h3>${debts().map(a => { const st = (a.fx && a.fx.status) || 'current'; return `<div class="row"><div class="l"><b>${esc(a.name)}</b><span>${STAT[st]} · ${money(a.balance, 2)} owed</span></div><button class="btn ghost" data-act="fxOpen" data-id="${a.id}">Open</button></div>`; }).join('') || '<div class="empty">No cards or loans yet.</div>'}</div>`;
}
function accountScreen(a) {
  const fx = a.fx || {}, cs = findCase(a.id), ob = curObl(a.id), st = fx.status || 'current';
  const t = ob ? payTotals(ob) : { posted: 0, submitted: 0 };
  const facts = [['Bureau-reported balance', fx.bureau != null ? money(fx.bureau, 2) : 'Unknown'], ['Balance you entered', money(a.balance, 2)], ['Past due', amt(fx.pastDue ?? null)], ['Statement amount due', ob ? amt(ob.statement) : 'Unknown'], ['Approved required amount', ob && ob.required != null ? money(ob.required, 2) : 'None approved'], ['Payment submitted', money(t.submitted, 2)], ['Payment posted', money(t.posted, 2)], ['Remaining this cycle', ob ? amt(remaining(ob)) : 'Unknown'], ['Next review date', cs && cs.review ? fmtD(cs.review) : 'Not set']];
  const offers = cs ? cs.offers : [];
  return `<div class="pagehead"><div><button class="link" data-act="fxBack">← Back to Fix</button><h1>${esc(a.name)}</h1><div class="sub">${STAT[st]}${fx.asOf ? ' · reported ' + fmtD(fx.asOf) : ''}${fx.verified ? ' · identity verified' : ''}</div></div><button class="btn ghost" data-act="fxEditDebt" data-id="${a.id}">Edit details</button></div>
  <div class="facts">${facts.map(([k, v]) => `<div class="fact"><span>${k}</span><b class="num">${v}</b></div>`).join('')}</div>
  <div class="tools" style="margin:12px 0"><button class="btn" data-act="fxAddObl" data-id="${a.id}">Add amount due</button><button class="btn" data-act="fxLogPay" data-id="${a.id}">Log a payment</button><button class="btn ghost" data-act="fxMatchPay" data-id="${a.id}">Reconcile imported payment</button><button class="btn ghost" data-act="fxEvent" data-id="${a.id}">Log a contact</button><button class="btn ghost" data-act="fxAddOffer" data-id="${a.id}">Add an offer</button><button class="btn ghost" data-act="fxDraft" data-id="${a.id}">Draft a message</button></div>
  <div class="grid g2"><div class="card"><h3>Timeline</h3><div class="tl">${cs && cs.events.length ? cs.events.slice().sort((x, y) => y.date.localeCompare(x.date)).map(e => `<div><b>${esc(e.type.replace(/_/g, ' '))}</b> <span class="sub">${fmtD(e.date)}</span><br><span class="note">${esc(e.note || '')}</span></div>`).join('') : '<div class="empty" style="padding:0">No contact logged.</div>'}</div></div>
  <div class="card"><h3>Offers</h3>${offers.map(offerBlock).join('') || '<div class="empty">No offers yet.</div>'}</div></div>
  <div class="card" style="margin-top:14px"><h3>Amounts due and payments</h3>${obls(a.id).map(o => { const ps = payState(o); const pays = F().pays.filter(p => p.obl === o.id); return `<div class="row"><div class="l"><b>Due ${fmtD(o.due)} · pay ${amt(needed(o))}</b><span>Statement ${amt(o.statement)} · ${o.source === 'offer' ? 'one-cycle arrangement amount' : 'from statement'} · ${ps === 'posted' ? 'Posted' : ps === 'submitted' ? 'Submitted, not posted' : ps === 'failed' ? 'Failed' : 'No payment logged'}</span>${pays.map(p => `<span>${fmtD(p.date)} · ${money(p.amount, 2)} · ${p.state}${p.ref ? ' · ref ' + esc(p.ref) : ''}</span>`).join('')}</div></div>`; }).join('') || '<div class="empty">No amounts due logged.</div>'}</div>
  <div class="card" style="margin-top:14px"><h3>Imported payment confirmations</h3>${S().txns.filter(t=>t.acct===a.id&&t.amount<0&&confirmedLegacy(t)).map(t=>`<div class="row"><div class="l wrap"><b>${fmtD(t.date)} · ${money(-t.amount,2)}</b><span>${esc(t.desc)}</span><span>${F().pays.some(p=>p.txnId===t.id)?'Reconciled':'Payment recorded; verify billing-cycle eligibility'}</span></div></div>`).join('')||'<div class="empty">No imported confirmations.</div>'}</div><div class="card" style="margin-top:14px"><h3>Saved messages</h3>${F().msgs.filter(m => m.acct === a.id).map(m => `<div class="row"><div class="l"><b>${fmtD(m.date)}</b><span style="white-space:pre-wrap">${esc(m.text.slice(0, 220))}…</span></div></div>`).join('') || '<div class="empty">Drafts you save appear here. Nothing is sent from this app.</div>'}</div>`;
}
function offerBlock(o) {
  return `<div style="padding:8px 0;border-top:1px solid var(--line)"><b>${esc(o.type.replace(/_/g, ' '))}</b> <span class="pill ${o.state === 'rejected' ? 'c' : ''}">${o.state}</span><div class="note">Today ${amt(o.today)} · installment ${amt(o.inst)}${o.freq ? ' ' + o.freq : ''}${o.count ? ' × ' + o.count : ''} · APR ${o.apr != null ? o.apr + '%' : 'unknown'}${o.end ? ' · ends ' + fmtD(o.end) : ''}</div>${o.state === 'received' ? `<div class="tools" style="margin-top:6px"><button class="btn ghost" data-act="fxOfferState" data-id="${o.id}" data-st="accepted">I accepted this</button><button class="btn ghost" data-act="fxOfferState" data-id="${o.id}" data-st="rejected">Reject</button></div>` : ''}</div>`;
}
function remaining(o) { const n=needed(o); return n==null?null:Math.max(0,Math.round((n-payTotals(o).posted)*100)/100); }
function offerTotal(o) { if(o.type==='one_time_reduced'||o.type==='fee_waiver') return o.today ?? o.inst ?? null; if(o.inst==null||!Number.isInteger(o.count)||o.count<1)return null; if(o.today>0&&o.initialIncluded==null)return null; return Math.round((o.inst*o.count+(o.initialIncluded===false?(o.today||0):0))*100)/100; }
function planView() {
  repairPayments(); const p = F().plan, ups = F().obls.filter(o => payState(o) !== 'posted').sort((a, b) => a.due.localeCompare(b.due));
  const cal = `<div class="card" style="margin-top:14px"><h3>Due dates ahead</h3>${ups.map(o => { const a = acct(o.acct), d = dayDiff(o.due); return `<div class="row"><div class="l"><b>${esc(a ? a.name : 'Account')}</b><span>${fmtD(o.due)} · ${d < 0 ? 'overdue' : d === 0 ? 'today' : 'in ' + d + ' days'}</span></div><span class="num">${amt(remaining(o))}</span></div>`; }).join('') || '<div class="empty">No upcoming amounts logged.</div>'}</div>`;
  if (!p) return `<div class="card empty">Set your pay and monthly costs to see a weekly plan.<div style="margin-top:10px"><button class="btn" data-act="fxPlan">Start the plan</button></div></div>${cal}`;
  const c = planCalc(p), m = x => money(x / 100, 2), w = x => money(x / 400, 2);
  const m0 = x => money(x / 100), rows = [['Essentials', c.parts.essentials], ['Emergency reserve', c.parts.reserve], ['Debt payments', c.parts.debt], ['Safety fund', c.parts.safety], [c.left < 0 ? 'Shortfall' : 'Cushion', c.left]];
  return `${p.confirmed ? '' : '<div class="banner"><span>Provisional. Not confirmed yet.</span></div>'}
  <div class="kpis"><div class="kpi"><span>4 paychecks</span><b class="num">${m0(c.inc4)}</b></div><div class="kpi"><span>Per year</span><b class="num">${m0(c.annual)}</b></div><div class="kpi"><span>Avg month</span><b class="num">${m0(c.avg)}</b></div></div>
  <div class="card" style="margin-top:12px"><h3>Allocation <button class="link" data-act="fxPlan">Edit</button></h3>${rows.map(([k, v]) => `<div class="row"><div class="l"><b>${k}</b></div><span class="num ${v < 0 ? 'neg' : ''}" style="text-align:right"><b>${money(v / 100, 0)}</b><span class="sub" style="display:block">${money(v / 400, 0)} / week</span></span></div>`).join('')}<div class="row"><div class="l"><b>Weekly pay</b></div><span class="num"><b>${m(c.weeklyIncome)}</b></span></div></div>${cal}`;
}
function compareView() {
  const all = []; F().cases.forEach(c => c.offers.forEach(o => all.push({ o, a: acct(c.acct) })));
  if (!all.length) return '<div class="card empty">No offers yet.</div>';
  const rows = [['Account', x => x.a ? x.a.name : '?'], ['Type', x => x.o.type.replace(/_/g, ' ')], ['Status', x => x.o.state], ['Due today', x => amt(x.o.today)], ['Installment', x => amt(x.o.inst) + (x.o.freq ? ' ' + x.o.freq : '')], ['Number of installments', x => x.o.count ?? 'Unknown'], ['Initial payment included', x => x.o.initialIncluded == null ? 'Unknown' : x.o.initialIncluded ? 'Yes' : 'No'], ['Known installment total', x => offerTotal(x.o) == null ? 'Unknown (verify installment terms)' : money(offerTotal(x.o), 2)], ['APR during', x => x.o.apr != null ? x.o.apr + '%' : 'Unknown'], ['APR after', x => x.o.post != null ? x.o.post + '%' : 'Unknown'], ['Fee waived', x => amt(x.o.fee)], ['Enroll by', x => x.o.due ? fmtD(x.o.due) : 'Unknown'], ['Ends', x => x.o.end ? fmtD(x.o.end) : 'Unknown'], ['Repeats', x => x.o.recurring ? 'Yes' : 'One time']];
  return all.map(x => `<div class="card"><h3>${esc(x.a ? x.a.name : '?')} <span class="pill ${x.o.state === 'rejected' ? 'c' : ''}">${x.o.state}</span></h3>${rows.slice(1).filter(([k]) => k !== 'Status').map(([k, fn]) => { const v = String(fn(x)); return `<div class="row" style="padding:9px 0"><div class="l"><span style="font-size:13.5px">${k}</span></div><b class="num" style="font-weight:600;${v === 'Unknown' ? 'color:var(--mute)' : ''}">${esc(v === 'Unknown' ? '—' : v)}</b></div>`; }).join('')}</div>`).join('');
}
function logView() { return `<div class="card"><h3>Activity</h3>${F().audit.map(e => `<div class="row"><div class="l"><b>${esc(e.m)}</b><span>${new Date(e.ts).toLocaleString()}</span></div></div>`).join('') || '<div class="empty">Nothing yet.</div>'}</div>`; }
function settingsView() { return `<div class="card"><h3>Privacy</h3><div class="tools"><button class="btn" data-act="fxExport">Export my Fix data</button><button class="btn ghost" data-act="fxWipe">Delete all Fix data</button></div></div>`; }

views.fix = () => {
  seed();
  if (ui.fixAcct) { const a = acct(ui.fixAcct); if (a) return accountScreen(a); ui.fixAcct = null; }
  const k = ui.fixSub || 'issues';
  return `<div class="pagehead"><div><h1>Fix</h1></div></div>${chips()}${k === 'issues' ? fixHome() : k === 'plan' ? planView() : k === 'offers' ? compareView() : k === 'log' ? logView() : settingsView()}`;
};

// ---------- actions ----------
const A = actions, ask = PB.ask;
const done = () => { save(); PB.render(); };
A.fxOpen = el => { PB.go('fix'); ui.fixAcct = el.dataset.id; PB.render(); scrollTo(0, 0); };
A.fxBack = () => { ui.fixAcct = null; PB.render(); };
A.fxSub = el => { ui.fixSub = el.dataset.k; ui.fixAcct = null; PB.render(); };
A.fxSnooze = el => ask('Dismiss this item', [{ n: 'why', l: 'Reason (it comes back if you reopen it)' }], v => { if (!v.why) return false; F().snooze[el.dataset.key] = { reason: v.why, ts: Date.now() }; log('Dismissed an item: ' + v.why); done(); });
A.fxReopen = el => { delete F().snooze[el.dataset.key]; log('Reopened an item'); done(); };
A.fxEditDebt = el => { const a = acct(el.dataset.id), fx = a.fx || {}; ask('Details for ' + esc(a.name), [{ n: 'status', l: 'Reported status', opts: Object.entries(STAT).map(([v, t]) => ({ v, t })), v: fx.status || 'current' }, { n: 'bureau', l: 'Bureau-reported balance (blank if unknown)', t: 'number', v: fx.bureau }, { n: 'pastDue', l: 'Past due amount (blank if unknown)', t: 'number', v: fx.pastDue }, { n: 'asOf', l: 'Report date', t: 'date', v: fx.asOf || today() }, { n: 'verified', l: 'Debt identity verified?', opts: [{ v: 'no', t: 'No' }, { v: 'yes', t: 'Yes' }], v: fx.verified ? 'yes' : 'no' }], v => { a.fx = { status: v.status, bureau: nz(v.bureau), pastDue: nz(v.pastDue), asOf: v.asOf, verified: v.verified === 'yes' }; log('Updated details for ' + a.name); done(); }); };
A.fxAddObl = el => { const a = acct(el.dataset.id), cs = findCase(a.id), off = cs && cs.offers.find(o => o.state === 'accepted'); ask('Amount due: ' + esc(a.name), [{ n: 'due', l: 'Due date', t: 'date', v: today() }, { n: 'st', l: 'Amount on the statement (blank if unknown)', t: 'number' }, ...(off ? [{ n: 'req', l: `Approved required amount from your accepted ${off.type.replace(/_/g, ' ')} (blank if none)`, t: 'number', v: off.today }] : [])], v => { if (!v.due) return false; const req = off ? nz(v.req) : null; F().obls.push({ id: uid(), acct: a.id, due: v.due, statement: nz(v.st), required: req, source: req != null ? 'offer' : 'statement', offer: req != null ? off.id : null }); log('Added an amount due for ' + a.name); done(); }); };
A.fxLogPay = el => { const a = acct(el.dataset.id), list = obls(a.id); if (!list.length) return alert('Add an amount due first.'); ask('Log a payment', [{ n: 'obl', l: 'For which due date', opts: list.map(o => ({ v: o.id, t: 'Due ' + fmtD(o.due) + ' · ' + amt(needed(o)) })) }, { n: 'amount', l: 'Amount', t: 'number' }, { n: 'date', l: 'Effective date', t: 'date', v: today() }, { n: 'state', l: 'State', opts: [{ v: 'submitted', t: 'Submitted' }, { v: 'posted', t: 'Posted (confirmed)' }, { v: 'failed', t: 'Failed or reversed' }] }, { n: 'ref', l: 'Last 4 of confirmation (optional)' }], v => { if (!(v.amount > 0)) return false; const key = `${v.obl}|${v.amount}|${v.date}`, prev = F().pays.filter(p => p.key === key).pop(); if (prev && prev.state === v.state) { alert('That payment is already logged in this state.'); return false; } F().pays.push({ id: uid(), obl: v.obl, amount: v.amount, date: v.date, state: v.state, ref: (v.ref || '').slice(-4), key, ts: Date.now() }); log(`Payment ${v.state} for ${a.name}`); done(); }); };
A.fxAlreadyPaid=el=>{
 const a=acct(el.dataset.id),o=a&&curObl(a.id);if(!o)return;
 ask('Confirm payment already made',[{n:'amount',l:'Amount actually posted',t:'number',v:remaining(o)??needed(o)},{n:'date',l:'Effective payment date',t:'date',v:o.due},{n:'ok',l:'Creditor confirmed this payment posted for this billing cycle?',opts:[{v:'no',t:'Not yet'},{v:'yes',t:'Yes'}]}],v=>{
 if(v.ok!=='yes'||!(v.amount>0)||!v.date||v.date>today())return false;
 const key=o.id+'|'+v.amount+'|'+v.date,prev=F().pays.filter(p=>p.key===key).pop();
 if(prev?.state==='failed')return alert('A failed or reversed payment is recorded. Verify before changing it.'),false;
 if(prev?.state!=='posted')F().pays.push({id:uid(),obl:o.id,amount:v.amount,date:v.date,state:'posted',key,ref:'',source:'user confirmed',ts:Date.now()});
 fulfillOffers();log('Confirmed existing payment for '+a.name);done();
 });
};
A.fxMatchPay = el => {
  const a=acct(el.dataset.id); if(!a)return;
  const list=obls(a.id), tx=S().txns.filter(t=>t.acct===a.id&&t.amount<0&&t.date&&!F().pays.some(p=>p.txnId===t.id));
  if(!list.length||!tx.length)return alert('No available imported transactions and obligations on this account. Add the obligation or log a verified payment manually.');
  ask('Reconcile a verified payment',[
    {n:'txn',l:'Select a confirmed creditor payment (not a purchase)',opts:[{v:'',t:'Choose transaction'},...tx.map(t=>({v:t.id,t: t.date+' | '+money(-t.amount,2)+' | '+t.desc}))]},
    {n:'obl',l:'Select the billing cycle this payment satisfies',opts:[{v:'',t:'Choose due date'},...list.map(o=>({v:o.id,t:o.due+' | remaining '+amt(remaining(o))}))]},
    {n:'confirmed',l:'Creditor confirmed posted and eligible for this cycle?',opts:[{v:'no',t:'Not verified'},{v:'yes',t:'Yes, verified'}]}
  ],v=>{
    const t=tx.find(t=>t.id===v.txn),o=list.find(o=>o.id===v.obl);
    if(!t||!o||v.confirmed!=='yes')return false;
    if(F().pays.some(p=>p.txnId===t.id))return false;
    const amount=-t.amount,key=o.id+'|'+amount+'|'+t.date,prev=F().pays.filter(p=>p.key===key).pop();
    if(prev?.state==='posted'){prev.txnId=t.id;done();return;}
    F().pays.push({id:uid(),obl:o.id,amount,date:t.date,state:'posted',ref:'',key,txnId:t.id,ts:Date.now()});
    log('Reconciled a user-verified imported payment for '+a.name);done();
  });
};
A.fxEvent = el => { const a = acct(el.dataset.id); ask('Log a contact', [{ n: 'type', l: 'What happened', opts: ['requested', 'denied', 'offer_received', 'reviewing', 'accepted', 'active', 'completed', 'expired', 'cancelled', 'follow_up'] }, { n: 'date', l: 'Date', t: 'date', v: today() }, { n: 'note', l: 'Note' }, { n: 'review', l: 'Next review date (optional)', t: 'date' }], v => { const c = getCase(a.id); c.events.push({ id: uid(), date: v.date, type: v.type, note: v.note }); c.state = v.type; if (v.review) c.review = v.review; log(`${v.type} logged for ${a.name}`); done(); }); };
A.fxAddOffer = el => { const a = acct(el.dataset.id); ask('Add an offer', [{ n: 'type', l: 'Type', opts: ['fixed_payment', 'one_time_reduced', 'catch_up', 'fee_waiver', 'apr_reduction', 'settlement'] }, { n: 'today', l: 'Due today (blank if unknown)', t: 'number' }, { n: 'inst', l: 'Installment amount', t: 'number' }, { n: 'freq', l: 'Frequency', opts: ['', 'weekly', 'biweekly', 'monthly'] }, { n: 'count', l: 'Number of installments', t: 'number' }, {n:'included',l:'Does installment count include the initial payment?',opts:[{v:'unknown',t:'Unknown'},{v:'yes',t:'Yes'},{v:'no',t:'No'}]}, { n: 'apr', l: 'APR during %', t: 'number' }, { n: 'post', l: 'APR after %', t: 'number' }, { n: 'fee', l: 'Fees waived', t: 'number' }, { n: 'due', l: 'Enroll by', t: 'date' }, { n: 'end', l: 'Offer ends', t: 'date' }, { n: 'rec', l: 'Repeats?', opts: [{ v: 'no', t: 'One time' }, { v: 'yes', t: 'Repeats' }] }], v => { const c = getCase(a.id), id = uid(); c.offers.push({ id, type: v.type, state: 'received', today: nz(v.today), inst: nz(v.inst), freq: v.freq || null, count: nz(v.count), initialIncluded:v.included==='yes'?true:v.included==='no'?false:null, apr: nz(v.apr), post: nz(v.post), fee: nz(v.fee), due: v.due || null, start: null, end: v.end || null, recurring: v.rec === 'yes' }); c.events.push({ id: uid(), date: today(), type: 'offer_received', note: v.type.replace(/_/g, ' ') }); c.state = 'offer_received'; log('Offer added for ' + a.name); done(); }); };
A.fxOfferState = el => { for (const c of F().cases) { const o = c.offers.find(x => x.id === el.dataset.id); if (o) { o.state = el.dataset.st; c.events.push({ id: uid(), date: today(), type: el.dataset.st, note: o.type.replace(/_/g, ' ') + ' (logged by you; nothing was sent)' }); c.state = el.dataset.st; if (o.state === 'accepted') o.start = o.start || today(); log(`Offer ${o.state}`); } } done(); };
A.fxPlan = () => { const p = F().plan || {}; ask('Paycheck plan', [{ n: 'weekly', l: 'Weekly take-home pay', t: 'number', v: p.weekly }, { n: 'essentials', l: 'Monthly essentials', t: 'number', v: p.essentials }, { n: 'reserve', l: 'Monthly emergency reserve', t: 'number', v: p.reserve ?? 0 }, { n: 'debt', l: 'Monthly debt payments (all required + extra)', t: 'number', v: p.debt ?? 0 }, { n: 'safety', l: 'Monthly job-loss safety fund', t: 'number', v: p.safety ?? 0 }, { n: 'confirmed', l: 'Have you confirmed card minimums and cash on hand?', opts: [{ v: 'no', t: 'Not yet' }, { v: 'yes', t: 'Yes' }], v: p.confirmed ? 'yes' : 'no' }], v => { if (!(v.weekly > 0)) return false; F().plan = { weekly: v.weekly, essentials: v.essentials || 0, reserve: v.reserve || 0, debt: v.debt || 0, safety: v.safety || 0, confirmed: v.confirmed === 'yes' }; log('Plan saved'); done(); }); };
A.fxExport = () => { const b = new Blob([JSON.stringify({ exported: new Date().toISOString(), fix: F(), debts: debts() }, null, 2)], { type: 'application/json' }), u = URL.createObjectURL(b), l = document.createElement('a'); l.href = u; l.download = 'pocketbook-fix-export.json'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
A.fxWipe = () => { if (!confirm('Delete all Fix data on this device?')) return; delete S().fix; debts().forEach(a => delete a.fx); done(); };
A.fxDraft = el => {
  const a = acct(el.dataset.id), cs = findCase(a.id), acc = cs && cs.offers.find(o => o.state === 'accepted');
  form.innerHTML = `<h2>Draft a message</h2>
  <label for="d_kind">Kind</label><select id="d_kind"><option value="initial">Ask for hardship help</option><option value="escalate">After a decline: ask for manual review</option><option value="followup">Before an arrangement ends</option></select>
  <label class="chk"><input type="checkbox" id="d_good"> I have a history of on-time payments</label>
  <label class="chk"><input type="checkbox" id="d_pay" checked> Ask for an affordable payment</label>
  <label class="chk"><input type="checkbox" id="d_apr"> Ask for a lower APR</label>
  <label class="chk"><input type="checkbox" id="d_fee"> Ask for late fees to be waived</label>
  <label class="chk"><input type="checkbox" id="d_rep" checked> Ask how it will be reported</label>
  <label for="d_why">Your hardship, in your own words (optional)</label><input id="d_why">
  <label for="d_name">Your name (optional)</label><input id="d_name">
  <label for="d_out">Message</label><textarea id="d_out" rows="9"></textarea>
  <div class="acts"><button type="button" class="btn ghost" id="d_close">Close</button><button type="button" class="btn ghost" id="d_gen">Write it</button><button type="button" class="btn ghost" id="d_copy">Copy</button><button type="button" class="btn" id="d_save">Save to timeline</button></div>`;
  dlg.showModal();
  const g = id => $('#' + id);
  const gen = () => {
    const k = g('d_kind').value, why = g('d_why').value.trim(), asks = [];
    if (g('d_pay').checked) asks.push('an affordable payment arrangement'); if (g('d_apr').checked) asks.push('a reduced APR'); if (g('d_fee').checked) asks.push('a waiver of recent late fees'); if (g('d_rep').checked) asks.push('how the account will be reported while the arrangement is active');
    const list = asks.length ? ' I am asking about: ' + asks.join(', ') + '.' : '';
    const good = g('d_good').checked ? ' I have a history of on-time payments on this account.' : '';
    const end = acc && acc.end ? fmtD(acc.end) : 'soon';
    let body = k === 'initial' ? `I am writing about my ${a.name} account. I am dealing with financial hardship${why ? ': ' + why : ''}.${good}${list} Could you tell me what hardship options are available, and send the terms and dates in writing?` : k === 'escalate' ? `Thank you for reviewing my earlier request about my ${a.name} account. I understand it was declined. I would like a manual or supervisor review, and to know when I can next apply.${why ? ' My situation: ' + why + '.' : ''}${good}${list}` : `The arrangement on my ${a.name} account ends ${end}. Before the next due date, I would like to know what help is available for the next cycle.${good}${list} Please confirm any new terms in writing.`;
    g('d_out').value = `Hello,\n\n${body}\n\nThank you,\n${g('d_name').value.trim()}`;
  };
  g('d_gen').onclick = gen; gen();
  g('d_close').onclick = () => dlg.close();
  g('d_copy').onclick = () => { g('d_out').select(); try { navigator.clipboard.writeText(g('d_out').value); } catch (e) { document.execCommand('copy'); } };
  g('d_save').onclick = () => { F().msgs.unshift({ id: uid(), acct: a.id, date: today(), text: g('d_out').value }); log('Saved a draft for ' + a.name); dlg.close(); done(); };
  form.onsubmit = e => e.preventDefault();
};

PB.fix = { F, getCase, log, findCase, payTotals, payState, remaining, offerTotal, repairPayments, issues };
PB.fixSummary = () => { seed(); const live = issues().filter(i => i.bucket !== 'done'); let due7 = 0; debts().forEach(a => { const o = curObl(a.id); if (!o) return; const d = dayDiff(o.due); if (payState(o) !== 'posted' && d <= 7 && d >= -30) due7 += remaining(o) || 0; }); if (!debts().length) return null; return { urgent: live.filter(i => i.sev <= 1).length, due7, offers: F().cases.reduce((n, c) => n + c.offers.filter(o => o.state === 'received').length, 0) }; };
})();
