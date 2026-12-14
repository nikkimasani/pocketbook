/* Import: bring numbers in from a ChatGPT summary (via a prompt + pasted JSON), a JSON file, or a bank CSV.
   Everything is parsed in this browser. Nothing is uploaded except the encrypted vault. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const { esc, money, uid, ui, views, actions, ic } = PB;
const S = () => PB.S();

const PROMPT = `I'm going to paste your answer into my personal finance app. Using only the financial information in this conversation and anything I've shared with you before, reply with ONE JSON object inside a single code block, and nothing else.

Rules:
- Use only facts I have actually given you. If something is unknown, use null. Never guess or invent numbers, dates or names.
- Amounts are plain numbers in US dollars, no symbols. Dates are YYYY-MM-DD.
- For cards and loans, "balance" is the amount owed, as a positive number.
- Identify accounts by lender name plus at most the last 4 digits (example: "Example Bank card 1234"). Never include full account numbers, SSN, passwords, or street addresses.
- "offers" are only offers a creditor actually made to me, not your suggestions.
- Leave out any section that has nothing in it.

Format:
{
 "pocketbook_import": 1,
 "accounts": [{"name":"", "type":"checking|savings|invest|credit|loan", "balance":0, "limit":null, "apr":null, "opened_year":null, "status":"current|late30|late60|late90|collections|chargeoff", "past_due":null, "bureau_balance":null, "as_of":null}],
 "obligations": [{"account":"", "due_date":"", "statement_amount":null, "required_amount":null}],
 "offers": [{"account":"", "type":"fixed_payment|one_time_reduced|catch_up|fee_waiver|apr_reduction|settlement", "due_today":null, "installment":null, "frequency":"weekly|biweekly|monthly|null", "installments":null, "apr":null, "apr_after":null, "fee_waived":null, "enroll_by":null, "ends":null, "status":null, "initial_payment_included":null}],
 "transactions": [{"date":"", "description":"", "amount":0, "category":"", "account":"", "payment_status":null, "obligation_due_date":null}],
 "budgets": {"Groceries": 0},
 "goals": [{"name":"", "target":0, "saved":0}],
 "credit": {"scores":[{"date":"", "score":0}], "late_payments":null, "hard_inquiries":null},
 "plan": {"weekly_pay":null, "monthly_essentials":null, "monthly_reserve":null, "monthly_debt":null, "monthly_safety":null}
}
For transactions, spending is negative and income is positive.`;

const TYPES = ['checking', 'savings', 'invest', 'credit', 'loan'], STATUS = ['current', 'late30', 'late60', 'late90', 'collections', 'chargeoff'];
const OFFER_TYPES = ['fixed_payment', 'one_time_reduced', 'catch_up', 'fee_waiver', 'apr_reduction', 'settlement'], FREQ = ['weekly', 'biweekly', 'monthly'];
const num = v => (typeof v === 'number' && isFinite(v)) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v.replace(/[$,]/g, '')) ? +v.replace(/[$,]/g, '') : null);
const dte = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v))) ? v : null;
const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const st = ui.imp = ui.imp || { text: '', parsed: null, error: '', done: null, mode: 'add', copied: false };

const ARR = ['accounts', 'obligations', 'offers', 'transactions', 'budgets', 'goals'];
function repair(t) {
  // phones and chat apps swap in curly quotes and odd spaces
  t = t.replace(/[\u201c\u201d\u201e\u201f\u2033]/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u00a0\u2009\u200a\u202f\u200b]/g, ' ');
  // a list that lost its brackets: "accounts": { ... }, { ... }  ->  "accounts": [ ... ]
  ARR.forEach(k => {
    const re = new RegExp('"' + k + '"\\s*:\\s*\\{', 'g'); let m;
    while ((m = re.exec(t))) {
      const i = m.index + m[0].length - 1; let depth = 0, str = false, end = -1;
      for (let p = i; p < t.length; p++) {
        const c = t[p];
        if (str) { if (c === '\\') p++; else if (c === '"') str = false; continue; }
        if (c === '"') str = true; else if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) { const nx = t.slice(p + 1).match(/^\s*,\s*\{/); if (nx) { p += nx[0].length; depth = 1; continue; } end = p; break; } }
      }
      if (end > 0) { t = t.slice(0, i) + '[' + t.slice(i, end + 1) + ']' + t.slice(end + 1); re.lastIndex = end + 2; }
    }
  });
  return t.replace(/,(\s*[}\]])/g, '$1');
}
PB.jsonRepair = repair;
function parse(text) {
  let t = String(text || '').trim();
  if (!t) throw new Error('Paste the reply first.');
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '');
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) throw new Error('No JSON found. Ask ChatGPT for only the JSON.');
  let o; try { o = JSON.parse(t.slice(i, j + 1)); } catch (e1) {
    try { o = JSON.parse(repair(t.slice(i, j + 1))); } catch (e) { throw new Error('Could not read that. Ask ChatGPT to resend it inside a code block.'); }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Expected a JSON object.');
  return o;
}

function plan(o) {
  const w = [], P = { accounts: [], obls: [], offers: [], txns: [], budgets: {}, goals: [], scores: [], credit: {}, plan: null, w };
  const names = new Map();
  (Array.isArray(o.accounts) ? o.accounts : []).forEach((a, n) => {
    if (!a || !a.name) return w.push(`Account ${n + 1} has no name, skipped.`);
    const type = TYPES.includes(a.type) ? a.type : null; if (!type) return w.push(`"${a.name}" has an unknown type, skipped.`);
    const bal = num(a.balance); if (bal == null) return w.push(`"${a.name}" has unknown balance; skipped from Accounts. Import into Credit reports to retain it.`);
    const acc = { name: String(a.name).slice(0, 60), type, balance: Math.abs(bal ?? 0) };
    if (type === 'credit' && num(a.limit) > 0) acc.limit = num(a.limit);
    if (num(a.apr) != null) acc.apr = num(a.apr);
    if (num(a.opened_year) > 1950) acc.opened = Math.round(num(a.opened_year));
    const fx = {}; let hasFx = false;
    if (STATUS.includes(a.status)) { fx.status = a.status; hasFx = true; }
    if (num(a.past_due) != null) { fx.pastDue = num(a.past_due); hasFx = true; }
    if (num(a.bureau_balance) != null) { fx.bureau = num(a.bureau_balance); hasFx = true; }
    if (dte(a.as_of)) { fx.asOf = a.as_of; hasFx = true; }
    if (hasFx && (type === 'credit' || type === 'loan')) { fx.verified = false; acc.fx = fx; }
    P.accounts.push(acc); names.set(key(acc.name), acc);
  });
  const known = n => { const k=key(n), incoming=P.accounts.filter(a=>key(a.name)===k); if(incoming.length===1)return incoming[0]; if(incoming.length>1)return null; const existing=S().accounts.filter(a=>key(a.name)===k);return existing.length===1?existing[0]:null; };
  const pickName = n => { const a = known(n); return a ? a.name : null; };
  (Array.isArray(o.obligations) ? o.obligations : []).forEach(x => {
    const nm = pickName(x && x.account), due = dte(x && x.due_date);
    if (!nm || !due) return w.push('An amount due was skipped (needs a known account and a YYYY-MM-DD date).');
    const stmt = num(x.statement_amount), req = num(x.required_amount);
    P.obls.push({ acct: nm, due, statement: stmt, required: req });
  });
  (Array.isArray(o.offers) ? o.offers : []).forEach(x => {
    const nm = pickName(x && x.account); if (!nm) return w.push('An offer was skipped because its account was not found.');
    const type = OFFER_TYPES.includes(x.type) ? x.type : null; if (!type) return w.push(`An offer for "${nm}" has an unknown type, skipped.`);
    P.offers.push({ acct: nm, type, state:['received','accepted','rejected','fulfilled','expired'].includes(x.status)?x.status:'received', initialIncluded:typeof x.initial_payment_included==='boolean'?x.initial_payment_included:null, today: num(x.due_today), inst: num(x.installment), freq: FREQ.includes(x.frequency) ? x.frequency : null, count: num(x.installments), apr: num(x.apr), post: num(x.apr_after), fee: num(x.fee_waived), due: dte(x.enroll_by), end: dte(x.ends) });
  });
  (Array.isArray(o.transactions) ? o.transactions : []).forEach(x => {
    const d = dte(x && x.date), amt = num(x && x.amount); if (!d || amt == null || !x.description) return;
    const cat = PB.CATS.find(c => c.toLowerCase() === String(x.category || '').toLowerCase()) || PB.guess(String(x.description), amt);
    P.txns.push({ date: d, desc: String(x.description).slice(0, 80), amount: amt, cat, acct: pickName(x.account), paymentStatus: ['posted','submitted','failed','reversed'].includes(x.payment_status)?x.payment_status:null, obligationDue:dte(x.obligation_due_date), reference:typeof x.confirmation_number==='string'?x.confirmation_number.slice(-4):null });
  });
  if (o.transactions && o.transactions.length > P.txns.length) w.push(`${o.transactions.length - P.txns.length} transactions skipped (missing date, amount or description).`);
  if (o.budgets && typeof o.budgets === 'object') Object.entries(o.budgets).forEach(([k, v]) => { const c = PB.CATS.find(x => x.toLowerCase() === k.toLowerCase()); if (c && num(v) > 0) P.budgets[c] = num(v); });
  (Array.isArray(o.goals) ? o.goals : []).forEach(g => { if (g && g.name && num(g.target) > 0) P.goals.push({ name: String(g.name).slice(0, 50), target: num(g.target), saved: num(g.saved) || 0 }); });
  const c = o.credit || {};
  (Array.isArray(c.scores) ? c.scores : []).forEach(s => { const sc = num(s && s.score); if (dte(s && s.date) && sc >= 300 && sc <= 850) P.scores.push({ date: s.date, score: Math.round(sc) }); });
  if (num(c.late_payments) != null) P.credit.missed = Math.max(0, Math.round(num(c.late_payments)));
  if (num(c.hard_inquiries) != null) P.credit.inquiries = Math.max(0, Math.round(num(c.hard_inquiries)));
  const p = o.plan || {};
  if (num(p.weekly_pay) > 0) P.plan = { weekly: num(p.weekly_pay), essentials: num(p.monthly_essentials) || 0, reserve: num(p.monthly_reserve) || 0, debt: num(p.monthly_debt) || 0, safety: num(p.monthly_safety) || 0, confirmed: false };
  return P;
}
const counts = P => [['accounts', P.accounts.length], ['amounts due', P.obls.length], ['offers', P.offers.length], ['transactions', P.txns.length], ['budgets', Object.keys(P.budgets).length], ['goals', P.goals.length], ['credit scores', P.scores.length], ['paycheck plan', P.plan ? 1 : 0]].filter(x => x[1]);

function apply(P, replace) {
  let s = S();
  if (replace) { PB.setS(PB.blank()); s = S(); }
  const find = n => {const hits=s.accounts.filter(a=>key(a.name)===key(n));return hits.length===1?hits[0]:null;};
  P.accounts.forEach(a => {
    const hits=s.accounts.filter(x=>key(x.name)===key(a.name)&&x.type===a.type&&(!a.opened||!x.opened||a.opened===x.opened));
    if(hits.length>1){P.w.push('Ambiguous account; not merged: '+a.name);return;}
    const ex=hits[0]; if(ex){
      const protectedBalance=ex.sfid||ex.pid||(a.fx&&a.fx.asOf&&ex.fx?.asOf&&a.fx.asOf<ex.fx.asOf);
      if(!protectedBalance && a.fx?.bureau==null)ex.balance=a.balance;
      if(a.limit&&!ex.limit)ex.limit=a.limit;
      if(a.apr!=null&&ex.apr==null)ex.apr=a.apr;
      if(a.opened&&!ex.opened)ex.opened=a.opened;
      if(a.fx&&(!ex.fx?.asOf||(a.fx.asOf&&a.fx.asOf>=ex.fx.asOf)))ex.fx={...ex.fx,...a.fx,verified:ex.fx?.verified||false};
    } else s.accounts.push({id:uid(),...a});
  });
  const F = PB.fix && PB.fix.F();
  const aid = n => { const a = find(n); return a ? a.id : null; };
  if (F) {
    P.obls.forEach(o => { const id = aid(o.acct); if (!id) return; const prior=F.obls.find(x=>x.acct===id&&x.due===o.due);if(prior){if(o.statement!=null&&prior.statement==null)prior.statement=o.statement;if(o.required!=null&&prior.required==null)prior.required=o.required;return;} F.obls.push({ id: uid(), acct: id, due: o.due, statement: o.statement, required: o.required, source: o.required != null ? 'offer' : 'statement', offer: null }); });
    P.offers.forEach(o => { const id = aid(o.acct); if (!id) return; const c = PB.fix.getCase(id); const old=c.offers.find(x=>x.type===o.type&&x.today===o.today&&x.inst===o.inst&&x.end===o.end); if(old){if(o.initialIncluded!=null)old.initialIncluded=o.initialIncluded;if(o.state==='accepted'&&old.state==='received')old.state='accepted';return;} c.offers.push({ id: uid(), type: o.type, state: o.state, initialIncluded:o.initialIncluded, today: o.today, inst: o.inst, freq: o.freq, count: o.count, apr: o.apr, post: o.post, fee: o.fee, due: o.due, start: null, end: o.end, recurring: false, note: 'Imported, check the terms' }); c.events.push({ id: uid(), date: PB.today(), type: 'offer_received', note: o.type.replace(/_/g, ' ') + ' (imported)' }); });
    if (P.plan) F.plan = P.plan;
    PB.fix.log('Imported from a ChatGPT summary');
  }
  const dup = new Set(s.txns.map(t=>[t.acct||'',t.date,t.desc,t.amount].join('|')));
  P.txns.forEach(t=>{
    const a=t.acct?find(t.acct):null;
    const k=[a?.id||'',t.date,t.desc,t.amount].join('|');
    if(!dup.has(k)){dup.add(k);s.txns.push({id:uid(),date:t.date,desc:t.desc,amount:t.amount,cat:t.cat,acct:a?.id||null});}
    if(!F||!a||!t.paymentStatus||!t.obligationDue||t.amount>=0)return;
    const hits=F.obls.filter(o=>o.acct===a.id&&o.due===t.obligationDue);
    if(hits.length!==1)return;
    const o=hits[0],amount=-t.amount,key=o.id+'|'+amount+'|'+t.date,state=t.paymentStatus==='reversed'?'failed':t.paymentStatus;
    const prev=F.pays.filter(p=>p.key===key).pop();
    if(prev?.state===state)return;
    F.pays.push({id:uid(),obl:o.id,amount,date:t.date,state,ref:t.reference||'',key,ts:Date.now()});
  });
  s.txns.sort((x, y) => y.date.localeCompare(x.date));
  Object.assign(s.budgets, P.budgets);
  P.goals.forEach(g => { if (!s.goals.some(x => key(x.name) === key(g.name))) s.goals.push({ id: uid(), ...g }); });
  P.scores.forEach(x => { if (!s.credit.history.some(h => h.date === x.date)) s.credit.history.push(x); }); s.credit.history.sort((a, b) => a.date.localeCompare(b.date));
  Object.assign(s.credit, P.credit);
  s.sample = false; PB.save();
}

const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch (e) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } };

views.import = () => {
  const P = st.parsed;
  const sampleNow = S().sample;
  const prev = P ? `<div class="card"><h3>Preview</h3>
    <div class="tools" style="margin-bottom:10px">${counts(P).map(([n, c]) => `<span class="pill">${c} ${n}</span>`).join('') || '<span class="note">Nothing usable found.</span>'}</div>
    ${P.w.length ? `<div class="banner"><span><b>Check:</b><br>${P.w.slice(0, 8).map(esc).join('<br>')}</span></div>` : ''}
    ${sampleNow ? '' : `<label for="imp_mode">Mode</label><select id="imp_mode"><option value="add" ${st.mode === 'add' ? 'selected' : ''}>Add to existing</option><option value="replace" ${st.mode === 'replace' ? 'selected' : ''}>Replace everything</option></select>`}
    <div class="acts"><button class="btn ghost" data-act="impReset">Start over</button><button class="btn" data-act="impApply" ${counts(P).length ? '' : 'disabled'}>Import</button></div></div>` : '';
  const done = st.done ? `<div class="banner info"><span><b>Imported.</b> ${esc(st.done)}</span><span class="tools"><button class="btn" data-go="overview">Home</button></span></div>` : '';
  return `<div class="pagehead"><h1>Import</h1></div>${done}
  <div class="card"><h3>From ChatGPT</h3>
    <p><span class="stepn">1</span><b>Copy the prompt</b></p><div class="codebox" id="imp_prompt">${esc(PROMPT)}</div>
    <div class="tools" style="margin:10px 0 16px"><button class="btn" data-act="impCopy">${st.copied ? 'Copied' : 'Copy prompt'}</button></div>
    <p><span class="stepn">2</span><b>Paste it into ChatGPT, copy the reply</b></p>
    <p><span class="stepn">3</span><b>Paste it here</b></p>
    <textarea id="imp_txt" rows="6" autocorrect="off" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="{ ... }" aria-label="ChatGPT reply">${esc(st.text)}</textarea>
    ${st.error ? `<p class="neg" role="alert" style="margin:8px 0 0">${esc(st.error)}</p>` : ''}
    <div class="tools" style="margin-top:12px"><button class="btn" data-act="impPreview">Preview</button><label class="btn ghost" style="margin:0;cursor:pointer;color:var(--text)">Choose file<input id="imp_file" type="file" accept=".json,.txt,application/json" hidden></label></div>
  </div>${prev}
  <div class="card"><h3>Bank CSV</h3><button class="btn ghost" data-act="importCsv">Choose a CSV</button></div>`;
};

const render = () => PB.render();
const bind = () => {
  const t = document.getElementById('imp_txt'); if (t) t.oninput = e => { st.text = e.target.value; };
  const m = document.getElementById('imp_mode'); if (m) m.onchange = e => { st.mode = e.target.value; };
  const f = document.getElementById('imp_file'); if (f) f.onchange = () => { const r = new FileReader(); r.onload = () => { st.text = String(r.result); actions.impPreview(); }; if (f.files[0]) r.readAsText(f.files[0]); };
};
PB.afterRender = () => { if (PB.ui.tab === 'import') bind(); };

actions.impCopy = async () => { await copy(PROMPT); st.copied = true; render(); setTimeout(() => { st.copied = false; if (PB.ui.tab === 'import') render(); }, 2500); };
actions.impPreview = () => {
  const t = document.getElementById('imp_txt'); if (t) st.text = t.value;
  st.done = null;
  try { st.parsed = plan(parse(st.text)); st.error = ''; if (!counts(st.parsed).length) st.error = 'I read the JSON but found nothing I can import. Check that it follows the format.'; }
  catch (e) { st.parsed = null; st.error = e.message; }
  render();
};
actions.impReset = () => { st.text = ''; st.parsed = null; st.error = ''; st.done = null; render(); };
actions.impApply = () => {
  if (!st.parsed) return;
  const replace = S().sample || st.mode === 'replace';
  if (replace && !S().sample && !confirm('Replace everything currently in Pocketbook with this import?')) return;
  const c = counts(st.parsed).map(([n, k]) => k + ' ' + n).join(', ');
  apply(st.parsed, replace);
  st.done = c + '.'; st.parsed = null; st.text = ''; st.error = '';
  render(); scrollTo(0, 0);
};
PB.importTools = { parse, plan, counts, apply, PROMPT };
})();
