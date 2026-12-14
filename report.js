/* Credit report: permissioned, user-supplied report records. No live bureau API is configured.
   Manual JSON imports are parsed locally and persisted via the existing encrypted vault. */
(() => {
'use strict';
const PB = window.PB; if (!PB) return;
const { esc, money, views, actions, ui, uid } = PB;
const S = () => PB.S();
const st = ui.rep = { text: '', err: '', msg: '', importing: false, archive: null };

const PROMPT = `I'm going to paste your answer into my personal finance app. Below is the text of my credit report (I removed my SSN, birth date and street addresses). Using only what is in the report, reply with ONE JSON object inside a single code block, and nothing else.

Rules:
- Use only facts in the report. If something is missing, use null. Never guess.
- Amounts are plain US-dollar numbers, no symbols. Dates are YYYY-MM-DD, or YYYY-MM if the day is missing.
- Identify each account by creditor name plus at most the last 4 digits. Never include full account numbers, SSN, birth date or addresses.
- Include every account: open, closed, paid, collections and charge-offs. Keep bureau reports separate. Include monthly payment history explicitly reported.
- "inquiries" are hard inquiries only.

Format:
{"pocketbook_report":1,"as_of":null,"bureau":null,"scores":[{"date":null,"score":null,"model":null,"bureau":null}],"tradelines":[{"name":"","kind":"card|store|auto|mortgage|student|personal|collection|other","status":"open|closed|paid|collection|chargeoff","balance":0,"limit":null,"past_due":null,"opened":"","last_reported":"","worst_late":"none|30|60|90|120+","current_status":"current|late30|late60|late90|null","payment_history":[{"period":"YYYY-MM","status":""}],"bureaus":["TU","EQ","EX"]}],"inquiries":[{"date":"","name":""}]}`;

const KIND = ['card', 'store', 'auto', 'mortgage', 'student', 'personal', 'collection', 'other'], STAT = ['open', 'closed', 'paid', 'collection', 'chargeoff'], LATE = ['none', '30', '60', '90', '120+'], BUR = ['TU', 'EQ', 'EX'];
const KLAB = { card: 'Credit card', store: 'Store card', auto: 'Auto loan', mortgage: 'Mortgage', student: 'Student loan', personal: 'Personal loan', collection: 'Collection', other: 'Other' };
const num = v => { const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? +v.replace(/[$,]/g, '') : NaN); return isFinite(n) ? n : null; };
const dpart = v => (typeof v === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(v.trim())) ? v.trim() : null;
const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const l4 = n => { const m = String(n || '').match(/(?<!\d)\d{4}(?!\d)/g); return m ? m[m.length - 1] : null; };
const isDebtKind = k => k !== 'other' && k !== 'collection';
const lab = d => { if (!d) return ''; const p = d.split('-'); return p.length > 1 ? new Date(+p[0], +p[1] - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : p[0]; };
const daysSince = d => { const t = new Date((d || '') + 'T00:00:00'); return isNaN(t) ? null : Math.floor((Date.now() - t) / 86400000); };

function readJson(text) {
  let t = String(text || '').trim(); if (!t) throw new Error('Paste the reply first.');
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '');
  const i = t.indexOf('{'), j = t.lastIndexOf('}'); if (i < 0 || j <= i) throw new Error('No JSON found. Ask for only the JSON.');
  const raw = t.slice(i, j + 1);
  try { return JSON.parse(raw); } catch (e1) { try { return JSON.parse(PB.jsonRepair ? PB.jsonRepair(raw) : raw); } catch (e) { throw new Error('Could not read that. Ask for it again inside a code block.'); } }
}
function normalize(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.tradelines)) throw new Error('This does not look like a credit report summary.');
  const lines = [];
  o.tradelines.forEach(x => {
    if (!x || (!x.name && x.kind !== 'collection')) return;
    const kind = KIND.includes(x.kind) ? x.kind : 'other';
    let status = STAT.includes(x.status) ? x.status : (kind === 'collection' ? 'collection' : 'open');
    const t = { id: uid(), name: String(x.name || 'Unidentified collection').slice(0, 70), kind, status, balance: num(x.balance) == null ? null : Math.abs(num(x.balance)) };
    if (num(x.limit) > 0) t.limit = num(x.limit);
    if (num(x.past_due) > 0) t.pastDue = num(x.past_due);
    if (dpart(x.opened)) t.opened = dpart(x.opened);
    if (dpart(x.last_reported)) t.reported = dpart(x.last_reported);
    const wl = String(x.worst_late == null ? '' : x.worst_late).replace(/\s/g, ''); if (LATE.includes(wl) && wl !== 'none') t.late = wl;
    const b = Array.isArray(x.bureaus) ? x.bureaus.map(v => String(v).toUpperCase()).filter(v => BUR.includes(v)) : []; if (b.length) t.bureaus = [...new Set(b)];
    if (['late30','late60','late90','current'].includes(x.current_status)) t.currentStatus = x.current_status;
    if (Array.isArray(x.payment_history)) t.paymentHistory = x.payment_history.filter(p => p && /^\d{4}-\d{2}$/.test(p.period) && typeof p.status === 'string').map(p => ({period:p.period,status:p.status.slice(0,100)}));
    if (typeof x.account_id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(x.account_id)) t.sourceId = x.account_id;
    lines.push(t);
  });
  if (!lines.length) throw new Error('No accounts found in that reply.');
  const inq = (Array.isArray(o.inquiries) ? o.inquiries : []).filter(x => x && (x.name || x.date)).map(x => ({ date: dpart(x.date) || '', name: String(x.name || 'Unknown').slice(0, 60) })).slice(0, 80);
  const bureau=BUR.includes(o.bureau)?o.bureau:null;
  const scores=(Array.isArray(o.scores)?o.scores:[]).filter(x=>x&&Number.isInteger(x.score)&&x.score>=300&&x.score<=850&&dpart(x.date)).map(x=>({score:x.score,date:dpart(x.date),model:typeof x.model==='string'?x.model.slice(0,80):null,bureau:BUR.includes(x.bureau)?x.bureau:bureau}));
  return {asOf:dpart(o.as_of),tradelines:lines,inquiries:inq,inquiriesKnown:Array.isArray(o.inquiries),source:'manual_import',bureau,scores};
}
function matchAcct(t) {
  if (t.accountId) return S().accounts.find(a => a.id === t.accountId) || null;
  // Never infer ownership from a partial name or an unverified last four.
  return null;
}
function identity(t) { return t.sourceId ? JSON.stringify(['source',t.sourceId,key(t.name),t.kind]) : JSON.stringify([key(t.name),t.kind,t.opened || null,t.limit ?? null,t.kind === 'collection' ? t.balance : null]); }
function fromFinance(o) {
  if (!Array.isArray(o.accounts)) throw new Error('No financial accounts found.');
  const date = dpart(o.report_date) || null;
  return { pocketbook_report:1, as_of:date || null, bureau:null, scores:o.credit?.scores || [], tradelines:o.accounts.filter(a=>a && (['credit','loan'].includes(a.type)||a.status==='collections'||a.status==='chargeoff') && (a.bureau_balance!=null||a.status)).map(a=>({
    name:a.name,kind:a.status==='collections'?'collection':a.type==='credit'?'card':'personal',
    status:a.status==='collections'?'collection':a.status==='chargeoff'?'chargeoff':'open',
    balance:a.bureau_balance ?? a.balance ?? null,limit:a.limit,past_due:a.past_due,
    opened:a.opened_year?String(a.opened_year):null,last_reported:a.as_of,current_status:a.status,
    bureaus:[],account_id:a.account_id
  })),inquiries:null };
}
const isOpen = t => t.status === 'open';
const isBad = t => t.status === 'collection' || t.status === 'chargeoff' || t.kind === 'collection';
function hardCount(r) { const cut = new Date(); cut.setFullYear(cut.getFullYear() - 2); return r.inquiries.filter(q => { if (!q.date) return true; const t = new Date(q.date.length === 4 ? q.date + '-01-01' : q.date.length === 7 ? q.date + '-01' : q.date); return isNaN(t) || t >= cut; }).length; }

function pills(t, extra) {
  const p = [];
  p.push(isBad(t) ? `<span class="pill c">${t.status === 'chargeoff' ? 'Charge-off' : 'Collection'}</span>` : t.status === 'closed' || t.status === 'paid' ? `<span class="pill m">${t.status === 'paid' ? 'Paid' : 'Closed'}</span>` : `<span class="pill">Open</span>`);
  if (t.currentStatus) p.push('<span class="pill">'+esc(({current:'Reported current',late30:'Reported 30 days late',late60:'Reported 60 days late',late90:'Reported 90 days late'})[t.currentStatus]||'Status unknown')+'</span>');
  if (t.late) p.push(`<span class="pill c">Late ${t.late}</span>`);
  if (t.pastDue) p.push(`<span class="pill c">Past due ${money(t.pastDue)}</span>`);
  if (t.notmine) p.push('<span class="pill c">Not mine</span>');
  if (extra) p.push(extra);
  return `<div class="pills">${p.join('')}</div>`;
}
function line(t, withActions) {
  const m = matchAcct(t), un = withActions && isOpen(t) && !m && !t.notmine && t.kind !== 'collection';
  const sub = [KLAB[t.kind], t.opened ? 'opened ' + lab(t.opened) : '', t.limit ? 'limit ' + money(t.limit) : '', t.bureaus ? t.bureaus.join(' · ') : ''].filter(Boolean).join(' · ');
  const acts = withActions ? `<div class="rowact">${!m && !t.notmine && (un || isBad(t)) ? `<button class="btn ghost" data-act="repLink" data-id="${esc(t.id)}">Link existing account</button>${t.balance != null ? `<button class="btn ghost" data-act="repToAccts" data-id="${esc(t.id)}">Review & add to Fix</button>` : ''}` : m ? `<span class="pill">Linked to account</span>` : ''}<button class="btn ghost" data-act="repMine" data-id="${t.id}">${t.notmine ? 'Mine after all' : 'Not mine'}</button></div>` : '';
  return `<div class="row"><div class="l wrap"><b>${esc(t.name)}</b><span>${esc(sub)}</span>${pills(t, un ? '<span class="pill w">Not in Accounts</span>' : '')}</div><span class="num ${isBad(t) ? 'neg' : ''}">${t.balance == null ? 'Unknown' : money(t.balance, 2)}</span></div>${acts}${paymentHistory(t)}`;
}

const monthNames=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function paymentHistory(t) {
  const h=t.paymentHistory||[];if(!h.length)return '';
  const years=new Map();
  for(const p of h){const [y,m]=p.period.split('-');if(+m<1||+m>12)continue;if(!years.has(y))years.set(y,new Map());const map=years.get(y);if(map.has(+m)&&map.get(+m)!==p.status)map.set(+m,'Conflicting records');else map.set(+m,p.status);}
  const code=s=>{if(s==null)return ['·','var(--mute)','Not reported'];if(/^(OK|current|paid as agreed|on time)$/i.test(s))return ['✓','#36e29b',s];const m=/^(30|60|90|120)(?:plus|\+)?\s*(?:late|days?)?$/i.exec(s);if(m)return [m[1],'#ff8a73',s];if(/chargeoff|charge.off|collection/i.test(s))return ['CO','#ff8a73',s];return ['?','var(--mute)',s];};
  return '<details style="margin:6px 0 12px"><summary>Monthly payment history ('+h.length+' records)</summary><p class="sub">✓ Current · 30/60/90/120 Late · CO Charge-off or collection · ? Other status · dot: not reported</p>'+Array.from(years.entries()).sort((a,b)=>b[0].localeCompare(a[0])).map(([y,map])=>'<div style="margin:12px 0"><b>'+esc(y)+'</b><div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin-top:6px">'+monthNames.map((name,i)=>{const [v,color,title]=code(map.get(i+1));return '<div style="border:1px solid var(--line);border-radius:8px;padding:5px 2px;text-align:center" title="'+esc(title)+'" aria-label="'+esc(name+': '+title)+'"><div class="sub">'+name+'</div><b style="color:'+color+'">'+v+'</b></div>';}).join('')+'</div></div>').join('')+'</details>';
}
const bureauLabel=b=>({TU:'TransUnion',EQ:'Equifax',EX:'Experian'})[b]||'Bureau not specified';
function scorePanel(r){const s=r.scores||[];return s.length?'<div class="card" style="margin-bottom:12px"><h3>Reported credit scores</h3>'+s.map(x=>'<div class="row"><div class="l wrap"><b>'+esc(bureauLabel(x.bureau))+'</b><span>'+esc(x.model||'Model unknown')+' · '+esc(x.date)+'</span></div><b class="num">'+x.score+'</b></div>').join('')+'<p class="sub">Different scoring models and bureaus may produce different scores.</p></div>':'';}
function archivePanel(){const h=S().reportHistory||[];return h.length?'<div class="card" style="margin-top:12px"><h3>Saved credit reports</h3>'+h.map((x,i)=>'<div class="row"><div class="l wrap"><b>'+esc(bureauLabel(x.bureau))+'</b><span>'+esc(x.asOf||'Date unknown')+' · '+x.tradelines.length+' accounts</span></div><button class="btn ghost" data-act="repArchive" data-id="'+i+'">View</button></div>').join('')+'</div>':'';}
views.report = () => {
  const archived=st.archive!=null?(S().reportHistory||[])[st.archive]:null;
  if(archived)return '<div class="pagehead"><h1>Saved credit report</h1><button class="btn ghost" data-act="repArchiveBack">Back</button></div><div class="banner"><span>Read-only report from '+esc(archived.asOf||'unknown date')+' · '+esc(bureauLabel(archived.bureau))+'</span></div>'+scorePanel(archived)+'<div class="card">'+archived.tradelines.map(t=>line(t,false)).join('')+'</div>';
  const r = S().report, m = st.err ? `<div class="banner" role="alert"><span class="neg">${esc(st.err)}</span></div>` : st.msg ? `<div class="banner info"><span>${esc(st.msg)}</span></div>` : '';
  const head = `<div class="pagehead"><h1>Credit reports</h1><div class="tools">${r && !st.importing ? '<button class="btn ghost" data-act="repNew">Update</button>' : ''}<button class="btn" data-act="repManual">Add</button></div></div>`;
  const coverage = '<div class="card" style="margin-bottom:12px"><h3>Credit data sources</h3><p>Experian, Equifax and TransUnion: manual report import. Automatic credit retrieval is not configured.</p><p class="sub">A linked bank feed is not a credit bureau report. Reports can omit accounts and are dated snapshots.</p></div>';
  const importer = `<div class="card"><h3>${r ? 'Update report' : 'Import your report'}</h3>
    <p><span class="stepn">1</span><b>Pull your free reports</b></p>
    <p style="margin:0 0 14px"><a class="btn ghost" href="https://www.annualcreditreport.com" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;color:var(--text)">annualcreditreport.com</a></p>
    <p><b>Import a saved JSON report or Pocketbook export</b></p><p><button class="btn ghost" data-act="repFile">Choose JSON or TXT file</button></p><p class="sub">Raw PDF statements and unstructured text are not parsed by this version. No live bureau connection is active.</p><p><span class="stepn">2</span><b>Copy the prompt</b> and give it to your AI with the report text. Remove your SSN, birth date and addresses first.</p>
    <p style="margin:0 0 14px"><button class="btn ghost" data-act="repCopy">Copy prompt</button></p>
    <p><span class="stepn">3</span><b>Paste the reply</b></p>
    <textarea id="rep_txt" rows="5" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Paste the JSON here">${esc(st.text)}</textarea>
    <div class="tools" style="margin-top:12px"><button class="btn" data-act="repImport">Import selected report</button>${r ? '<button class="btn ghost" data-act="repCancel">Cancel</button>' : ''}</div></div>`;
  if (!r || st.importing) return `${head}${m}${coverage}${importer}`;
  const open = r.tradelines.filter(t => isOpen(t)), bad = r.tradelines.filter(isBad), closed = r.tradelines.filter(t => (t.status === 'closed' || t.status === 'paid') && !isBad(t));
  const flagged = r.tradelines.filter(t => t.notmine), age = daysSince(r.asOf);
  const untracked = open.filter(t => !matchAcct(t) && !t.notmine && t.kind !== 'collection').length;
  return `${head}${m}${coverage}
  ${scorePanel(r)}
  ${age != null && age > 30 ? `<div class="banner"><span>Pulled ${age} days ago.</span><a class="link" href="https://www.annualcreditreport.com" target="_blank" rel="noopener">Get a new one</a></div>` : ''}
  <div class="kpis" style="margin-bottom:12px"><div class="kpi" style="cursor:default"><span>Open</span><b>${open.length}</b></div><div class="kpi" style="cursor:default"><span>Collections</span><b class="${bad.length ? 'neg' : ''}">${bad.length}</b></div><div class="kpi" style="cursor:default"><span>Inquiries</span><b>${r.inquiriesKnown===false?'Unknown':hardCount(r)}</b></div></div>
  ${flagged.length ? `<div class="card" style="margin-bottom:14px"><h3>Not mine (${flagged.length})</h3><p class="sub" style="margin:0 0 8px">Freeze your credit at all three bureaus, report it at identitytheft.gov, then dispute each account with the bureau that lists it.</p><a class="btn ghost" href="https://www.identitytheft.gov" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;color:var(--text)">identitytheft.gov</a></div>` : ''}
  ${untracked ? `<div class="banner"><span>${untracked} open account${untracked === 1 ? ' is' : 's are'} not in your Accounts.</span></div>` : ''}
  ${open.length ? `<div class="card" style="margin-bottom:14px"><h3>Open accounts</h3>${open.map(t => line(t, true)).join('')}</div>` : ''}
  ${bad.length ? `<div class="card" style="margin-bottom:14px"><h3>Collections and charge-offs</h3>${bad.map(t => line(t, true)).join('')}</div>` : ''}
  ${closed.length ? `<div class="card" style="margin-bottom:14px"><h3>Closed (${closed.length})</h3>${closed.map(t => line(t, true)).join('')}</div>` : ''}
  <div class="card"><h3>Hard inquiries</h3>${r.inquiries.length ? r.inquiries.map(q => `<div class="row"><div class="l wrap"><b>${esc(q.name)}</b><span>${esc(lab(q.date))}</span></div></div>`).join('') : '<div class="empty">'+(r.inquiriesKnown===false?'Not supplied.':'None listed.')+'</div>'}</div>
  ${snapshotPanel(r)}${archivePanel()}<div class="sec" style="margin-top:18px"><h2>As of ${esc(lab(r.asOf) || r.asOf || 'Unknown')}</h2><button class="link" data-act="repClear">Clear report</button></div>`;
};

function snapshotPanel(r) {
  const h=S().reportHistory||[];
  if(!h.length)return '<div class="card" style="margin-top:12px"><h3>Report history</h3><p class="sub">Import another report to compare snapshots. Missing records are not proof of account closure.</p></div>';
  const prev=h[h.length-1], old=new Map();
  prev.tradelines.forEach(t=>{const k=identity(t);old.set(k,old.has(k)?null:t);});
  const changes=r.tradelines.filter(t=>r.tradelines.filter(q=>identity(q)===identity(t)).length===1).map(t=>({t,p:old.get(identity(t))})).filter(x=>x.p&&(x.t.balance!==x.p.balance||x.t.status!==x.p.status||x.t.pastDue!==x.p.pastDue||x.t.currentStatus!==x.p.currentStatus));
  return '<div class="card" style="margin-top:12px"><h3>Report history</h3><p class="sub">'+esc(String(h.length))+' older snapshot(s) saved. Comparing with '+esc(prev.asOf||'undated report')+'.</p>'+changes.map(({t,p})=>'<div class="row"><div class="l wrap"><b>'+esc(t.name)+'</b><span>'+esc(p.status+' → '+t.status)+' · '+esc(p.balance==null?'Unknown':money(p.balance,2))+' → '+esc(t.balance==null?'Unknown':money(t.balance,2))+'</span></div></div>').join('')+(!changes.length?'<p class="sub">No confidently matched changes.</p>':'')+'<p class="sub">Unmatched accounts require review; this comparison does not establish new or closed debt.</p></div>';
}
function copy(text) {
  const done = () => { st.msg = 'Prompt copied.'; st.err = ''; PB.render(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  function fallback() { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { st.err = 'Could not copy. Long-press the prompt in the Import tab instead.'; PB.render(); } ta.remove(); }
}
const keep = () => { const f = document.getElementById('rep_txt'); if (f) st.text = f.value; };

actions.repArchive=el=>{st.archive=Number(el.dataset.id);PB.render();};
actions.repArchiveBack=()=>{st.archive=null;PB.render();};
actions.repCopy = () => { keep(); copy(PROMPT); };
actions.repNew = () => { st.importing = true; st.err = st.msg = ''; PB.render(); };
actions.repCancel = () => { st.importing = false; st.err = ''; PB.render(); };
actions.repImport = () => {
  keep(); st.err = st.msg = '';
  try {
    const raw = readJson(st.text), financial = raw.pocketbook_import === 1, n = normalize(financial ? fromFinance(raw) : raw), old = S().report;
    if (financial) n.source = 'financial_export';
    const previous = old ? old.tradelines : [];
    n.tradelines.forEach(t => {
      const hits = previous.filter(p => identity(p) === identity(t));
      if (hits.length === 1 && n.tradelines.filter(p=>identity(p)===identity(t)).length===1) {
        t.id=hits[0].id; if(hits[0].notmine) t.notmine=true;
        if(hits[0].accountId) t.accountId=hits[0].accountId;
      }
    });
    const fingerprint = r => JSON.stringify([r.asOf,r.source,r.bureau,r.scores,r.inquiriesKnown,r.tradelines.map(t=>[identity(t),t.status,t.balance,t.pastDue,t.reported,t.currentStatus,t.paymentHistory]),r.inquiries]);
    if (old && fingerprint(old) !== fingerprint(n)) {
      const history = S().reportHistory || (S().reportHistory=[]);
      if (!history.some(r=>fingerprint(r)===fingerprint(old))) history.push(old);
    }
    S().report = n;
    S().credit=S().credit||{history:[]};S().credit.history=S().credit.history||[];
    for(const score of n.scores||[]){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(score.date))continue;
      const exact=S().credit.history.find(x=>x.date===score.date&&x.score===score.score&&(!x.model||x.model===score.model)&&(!x.bureau||x.bureau===score.bureau));
      if(exact){if(score.model)exact.model=score.model;if(score.bureau)exact.bureau=score.bureau;}
      else S().credit.history.push({...score});
    }
    S().credit.history.sort((a,b)=>a.date.localeCompare(b.date));
    if (!financial && Array.isArray(raw.inquiries)) S().credit.inquiries = hardCount(n); S().sample = false;
    st.text = ''; st.importing = false; PB.save();
    st.msg = `Imported ${n.tradelines.length} account${n.tradelines.length === 1 ? '' : 's'} and ${n.inquiriesKnown===false?'unknown inquiry count':n.inquiries.length+' inquiries'}. ${n.scores?.length||0} reported score(s).`;
  } catch (e) { st.err = e.message; }
  PB.render();
};
actions.repMine = el => { const t = (S().report || { tradelines: [] }).tradelines.find(x => x.id === el.dataset.id); if (!t) return; t.notmine = !t.notmine; PB.save(); PB.render(); };
function applyToFix(t,a) {
  const status = t.status === 'collection' ? 'collections' : t.status === 'chargeoff' ? 'chargeoff' : t.currentStatus;
  const old = a.fx || {};
  // Older bureau information must not overwrite a newer report or live balance.
  if (old.asOf && (!t.reported || old.asOf > t.reported)) return;
  a.fx = {...old,bureau:t.balance,pastDue:t.pastDue ?? null,asOf:t.reported || S().report.asOf || null,verified:false};
  if (status) a.fx.status=status;
  if (!a.limit && t.limit && a.type==='credit') a.limit=t.limit;
}
actions.repLink = el => {
  const t=S().report?.tradelines.find(x=>x.id===el.dataset.id);
  if(!t||t.notmine||matchAcct(t))return;
  const choices=S().accounts.filter(a=>['credit','loan'].includes(a.type));
  if(!choices.length)return alert('No debt accounts to link.');
  PB.ask('Verify the matching account', [{n:'acct',l:'Choose the same account (verify lender and identifier)',opts:[{v:'',t:'Select account'},...choices.map(a=>({v:a.id,t:a.name+' | '+(a.balance==null?'Unknown':money(a.balance,2))+' | opened '+(a.opened||'unknown')}))]}],v=>{
    const a=choices.find(a=>a.id===v.acct);if(!a)return false;
    if(S().report.tradelines.some(x=>x.id!==t.id&&x.accountId===a.id)) {alert('This account is already linked to a report entry. Review duplicates first.');return false;}
    t.accountId=a.id;applyToFix(t,a);S().sample=false;PB.save();PB.render();
  });
};
actions.repToAccts = el => {
  const t=S().report?.tradelines.find(x=>x.id===el.dataset.id);
  if(!t||t.notmine||matchAcct(t)||t.balance==null||(!isOpen(t)&&!isBad(t)))return;
  if(!confirm('Confirm this is your separate debt and not a duplicate of an existing account or collection. A reported balance is not a live balance.'))return;
  const type=['card','store'].includes(t.kind)?'credit':'loan',a={id:uid(),name:t.name,type,balance:t.balance,balanceSource:'credit_report'};
  if(t.opened)a.opened=+t.opened.slice(0,4);
  t.accountId=a.id;applyToFix(t,a);S().accounts.push(a);S().sample=false;PB.save();st.msg='Added reported debt to Fix; verify current balance and ownership.';PB.render();
};
actions.repFile = () => {
  const state=S(),input=document.createElement('input');input.type='file';input.accept='.json,.txt,application/json,text/plain';
  input.onchange=async()=>{const file=input.files?.[0];if(!file)return;try{if(file.size>5*1024*1024)throw Error('File exceeds 5 MB.');const content=await file.text();if(S()!==state)return;const raw=readJson(content);const preview=normalize(raw.pocketbook_import===1?fromFinance(raw):raw);st.text=content;st.importing=true;st.err='';st.msg='File ready: '+preview.tradelines.length+' records, '+(preview.scores?.length||0)+' scores. Tap Import selected report to save.';}catch(e){st.err=e.message;}PB.render();};input.click();
};
actions.repManual = () => {
  PB.ask('Add to report', [{ n: 'name', l: 'Creditor and last 4 digits' }, { n: 'kind', l: 'Type', opts: KIND.map(k => ({ v: k, t: KLAB[k] })) }, { n: 'status', l: 'Status', opts: STAT.map(s => ({ v: s, t: s[0].toUpperCase() + s.slice(1) })) }, { n: 'balance', l: 'Balance', t: 'number', v: 0 }, { n: 'limit', l: 'Credit limit (optional)', t: 'number' }], v => {
    if (!v.name || !v.name.trim()) return false;
    const t = { id: uid(), name: v.name.trim().slice(0, 70), kind: v.kind, status: v.status, balance: num(v.balance)==null ? null : Math.abs(v.balance) }; if (v.limit > 0) t.limit = v.limit;
    const r = S().report || (S().report = { asOf: PB.today(), tradelines: [], inquiries: [] }); r.tradelines.push(t); S().sample = false; PB.save(); st.importing = false; PB.render();
  });
};
actions.repClear = () => { if (!confirm('Clear the credit report from Pocketbook?')) return; delete S().report; delete S().reportHistory; PB.save(); st.msg = ''; PB.render(); };
const creditView=views.credit; if(creditView) views.credit=()=>'<div class="card" style="margin-bottom:12px"><h3>Credit report and debt discovery</h3><p class="sub">Import reported accounts, review new debts and link them to Fix. Live bureau access is not configured.</p><button class="btn" data-go="report">Open credit reports</button></div>'+creditView();
const priorSet=PB.setS;PB.setS=v=>{st.text='';st.err='';st.msg='';st.archive=null;st.importing=false;priorSet(v);};
PB.creditReport={normalize,fromFinance,paymentHistory};
})();
