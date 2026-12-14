/* Financial inbox: local extraction, explicit review, no mailbox access or network calls. */
(() => {
'use strict';
const PB=window.PB;if(!PB)return;
const {views,actions,ui,esc,money,uid}=PB;
const S=()=>PB.S(), F=()=>PB.fix.F();
const day=v=>{
  if(!v)return null;let y,m,d;
  const iso=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim());
  const us=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v.trim());
  const words=/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(v.trim());
  if(iso){y=+iso[1];m=+iso[2];d=+iso[3];}
  else if(us){m=+us[1];d=+us[2];y=+us[3]+(us[3].length===2?2000:0);}
  else if(words){m=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(words[1].slice(0,3).toLowerCase())+1;d=+words[2];y=+words[3];}
  else return null;
  const dt=new Date(Date.UTC(y,m-1,d));
  if(!m||dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return null;
  return String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
};
const DATE='(\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2})|[A-Za-z]+\\.?\\s+\\d{1,2},?\\s+\\d{4})';
const AMT='\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)';
const grab=(s,p)=>new RegExp(p,'i').exec(s)?.[1]||null;
const amount=(s,p)=>{const x=grab(s,p);return x==null?null:Number(x.replace(/,/g,''));};
function parse(raw){
  const s=String(raw||'').replace(/\s+/g,' ').trim();
  if(s.length>100000)throw Error('Paste one creditor notice at a time (100 KB maximum).');
  const last4=grab(s,'(?:ending\\s+in|ending|[•*]{2,}|\\.{3}|…)[\\s:.-]*(\\d{4})(?!\\d)');
  const payment=amount(s,'(?:payment\\s+(?:in\\s+the\\s+amount\\s+of|amount)|payment\\s+of|you\\s+paid)\\s*[:]?\\s*'+AMT);
  const postedDate=day(grab(s,'(?:payment\\s+posting\\s+date|posted\\s+date|posting\\s+date)\\s*[:]?\\s*'+DATE)||grab(s,'\\bposted\\s+to\\b[^.]{0,220}?\\s+on\\s+'+DATE));
  const due=day(grab(s,'(?:payment\\s+due\\s+date|due\\s+date|(?:payment|amount)\\s+is\\s+due(?:\\s+on)?)\\s*[:]?\\s*'+DATE));
  const minimum=amount(s,'(?:minimum\\s+amount\\s+due|minimum\\s+payment(?:\\s+due)?)\\s*[:]?\\s*'+AMT);
  const balance=amount(s,'statement\\s+balance\\s*[:]?\\s*'+AMT);
  const reduced=amount(s,'(?:reduced\\s+(?:minimum\\s+)?payment(?:\\s+amount)?|required\\s+payment)\\s*[:]?\\s*'+AMT);
  const pastDue=amount(s,'(?:amount\\s+past\\s+due|past[- ]due\\s+amount)\\s*[:]?\\s*'+AMT);
  return {last4,payment,postedDate,due,minimum,balance,reduced,pastDue};
}
const cents=v=>Number.isFinite(v)?Math.round(v*100):null;
const validAmount=(v,zero=false)=>Number.isFinite(v)&&v>=(zero?0:0.01)&&v<=1e8&&Math.abs(v*100-Math.round(v*100))<0.00001;
const debts=()=>S().accounts.filter(a=>PB.isDebt(a));
const label=a=>a.name+' | '+(a.opened?'opened '+a.opened:'opening date unknown');
const options=()=>[{v:'',t:'Choose creditor'},...debts().map(a=>({v:a.id,t:label(a)}))];
const moneyOr=v=>v==null?'Unknown':money(v,2);
let preview=null;
function finish(message){preview=null;ui.inboxMsg=message;S().sample=false;PB.save();PB.render();}
function applyPayment(a,o,amount,date){
  if(!a||!o||o.acct!==a.id||!validAmount(amount)||day(date)!==date||date>PB.today())throw Error('Check the account, date and payment amount.');
  const key=o.id+'|'+amount+'|'+date;
  const prev=F().pays.filter(p=>p.key===key).pop();
  if(prev?.state==='posted')return false;
  if(prev?.state==='failed'||prev?.state==='reversed')throw Error('This payment has a failed or reversed record. Verify with your creditor before changing it.');
  F().pays.push({id:uid(),obl:o.id,amount,date,state:'posted',key,ref:'',source:'reviewed_notice',ts:Date.now()});
  PB.fix.log('Verified posted payment from a creditor notice');
  return true;
}
function applyStatement(a,date,minimum,balance){
  if(!a||day(date)!==date||(minimum!=null&&!validAmount(minimum,true))||(balance!=null&&!validAmount(balance,true)))throw Error('Check the statement fields.');
  const hits=F().obls.filter(o=>o.acct===a.id&&o.due===date);
  if(hits.length>1)throw Error('Multiple obligations for this due date. Review duplicates in Fix first.');
  let o=hits[0];
  if(o&&minimum!=null&&o.statement!=null&&cents(o.statement)!==cents(minimum))throw Error('Existing statement amount differs. Review the obligation in Fix before replacing it.');
  if(!o){o={id:uid(),acct:a.id,due:date,statement:minimum,required:null,source:'statement',offer:null};F().obls.push(o);}
  else if(o.statement==null&&minimum!=null)o.statement=minimum;
  if(balance!=null)o.statementBalance=balance;
  PB.fix.log('Verified statement information from a creditor notice');
  return o;
}
function applyReduced(a,due,original,required){
  if(!a||day(due)!==due||!validAmount(required,true)||(original!=null&&(!validAmount(original,true)||required>original)))throw Error('Check the original and approved payment amounts.');
  const hits=F().obls.filter(o=>o.acct===a.id&&o.due===due);
  if(hits.length>1)throw Error('Multiple obligations for this due date. Review duplicates first.');
  let o=hits[0];
  if(o&&((o.required!=null&&cents(o.required)!==cents(required))||(original!=null&&o.statement!=null&&cents(o.statement)!==cents(original))))throw Error('Existing obligation has conflicting terms. Review it in Fix first.');
  const c=PB.fix.getCase(a.id);
  let offer=c.offers.find(x=>x.type==='one_time_reduced'&&x.end===due&&cents(x.today)===cents(required));
  if(!offer){
    const candidates=c.offers.filter(x=>x.type==='one_time_reduced'&&!x.end&&cents(x.today)===cents(required)&&['received','accepted'].includes(x.state));
    if(candidates.length>1)throw Error('Several possible matching offers. Review them in Fix first.');
    offer=candidates[0];
  }
  if(offer&&['rejected','expired'].includes(offer.state))throw Error('This offer was rejected or expired. Verify the new agreement first.');
  if(!offer){offer={id:uid(),type:'one_time_reduced',today:required,inst:required,count:1,freq:null,apr:null,post:null,fee:null,recurring:false,initialIncluded:true};c.offers.push(offer);}
  offer.state='accepted';offer.end=due;offer.initialIncluded=true;
  if(!o){o={id:uid(),acct:a.id,due,statement:original,required,source:'offer',offer:offer.id};F().obls.push(o);}
  else {if(o.statement==null)o.statement=original;o.required=required;o.source='offer';o.offer=offer.id;}
  if(PB.fix.payState(o)==='posted')offer.state='fulfilled';
  c.state=offer.state;
  PB.fix.log('Reviewed one-cycle payment agreement');
  return o;
}
function render(){
  const p=preview;
  return '<div class="pagehead"><h1>Financial inbox</h1></div>'+
  '<div class="card"><h3>Review creditor notices</h3><p class="sub">Paste a redacted payment confirmation, statement alert or hardship approval. Extraction stays in your browser; nothing is sent to an AI or mailbox provider. Confirm the creditor and terms before saving. Do not paste SSNs, full account numbers or verification codes.</p><textarea id="inboxText" rows="5" autocomplete="off" spellcheck="false" placeholder="Paste one notice"></textarea><div class="tools" style="margin-top:10px"><button class="btn" data-act="inboxParse">Extract details</button><button class="btn ghost" data-act="inboxClear">Clear</button></div></div>'+
  (ui.inboxMsg?'<div class="banner info"><span>'+esc(ui.inboxMsg)+'</span></div>':'')+
  (p?'<div class="card" style="margin-top:12px"><h3>Review extracted details</h3>'+
  [['Account ending',p.last4],['Payment amount',moneyOr(p.payment)],['Posting date',p.postedDate],['Due date',p.due],['Statement minimum',moneyOr(p.minimum)],['Statement balance',moneyOr(p.balance)],['Reduced payment',moneyOr(p.reduced)],['Past due',moneyOr(p.pastDue)]].map(([k,v])=>'<div class="row"><div class="l"><span>'+esc(k)+'</span></div><b>'+esc(v==null?'Unknown':v)+'</b></div>').join('')+
  '<p class="sub">Unknown fields stay unknown. The source text has been cleared. These are suggestions, not verified records.</p></div>':'')+
  '<div class="card" style="margin-top:12px"><h3>Apply after review</h3><div class="tools"><button class="btn ghost" data-act="inboxPayment">Confirm posted payment</button><button class="btn ghost" data-act="inboxStatement">Add statement</button><button class="btn ghost" data-act="inboxReduced">Approve one-cycle arrangement</button></div><p class="sub">This does not send payments or creditor messages. Full automatic Gmail sync is not configured.</p></div>';
}
actions.inboxClear=()=>{preview=null;ui.inboxMsg='';PB.render();};
actions.inboxParse=()=>{const el=document.getElementById('inboxText');try{preview=parse(el?.value);ui.inboxMsg='Review all amounts and dates before saving.';}catch(e){preview=null;ui.inboxMsg=e.message;}PB.render();};
const verified={n:'verify',l:'I verified these details with the creditor',opts:[{v:'no',t:'Not yet'},{v:'yes',t:'Yes, verified'}]};
actions.inboxPayment=()=>{
  const p=preview||{};
  PB.ask('Confirm creditor payment',[{n:'acct',l:'Creditor account (verify identity)',opts:options()},{n:'amt',l:'Posted amount',t:'number',v:p.payment},{n:'date',l:'Effective posting date',t:'date',v:p.postedDate},verified],v=>{
    const a=debts().find(a=>a.id===v.acct);
    if(!a||v.verify!=='yes'||!validAmount(v.amt)||day(v.date)!==v.date)return false;
    const choices=F().obls.filter(o=>o.acct===a.id);
    if(!choices.length){ui.inboxMsg='Add the billing-cycle obligation in Fix first.';PB.render();return;}
    // Close the first dialog before presenting the separate cycle selection.
    setTimeout(()=>PB.ask('Choose payment obligation',[{n:'obl',l:'Verified billing cycle',opts:[{v:'',t:'Choose due date'},...choices.map(o=>({v:o.id,t:o.due+' | remaining '+moneyOr(PB.fix.remaining(o))}))]},verified],q=>{
      const o=choices.find(o=>o.id===q.obl);if(!o||q.verify!=='yes')return false;
      try{const added=applyPayment(a,o,v.amt,v.date);const c=PB.fix.findCase(a.id),offer=c?.offers.find(x=>x.id===o.offer);if(offer?.type==='one_time_reduced'&&PB.fix.payState(o)==='posted')offer.state='fulfilled';finish(added?'Payment reconciled. No balance was changed.':'Payment already reconciled.');}catch(e){alert(e.message);return false;}
    }),0);
  });
};
actions.inboxStatement=()=>{const p=preview||{};PB.ask('Review statement',[{n:'acct',l:'Creditor account',opts:options()},{n:'due',l:'Payment due date',t:'date',v:p.due},{n:'minimum',l:'Statement minimum (optional)',t:'number',v:p.minimum},{n:'balance',l:'Statement balance (optional)',t:'number',v:p.balance},verified],v=>{
  if(v.verify!=='yes')return false;try{applyStatement(debts().find(a=>a.id===v.acct),v.due,Number.isNaN(v.minimum)?null:v.minimum,Number.isNaN(v.balance)?null:v.balance);finish('Statement saved. Existing approved reduced payments and live balances are preserved.');}catch(e){alert(e.message);return false;}
});};
actions.inboxReduced=()=>{const p=preview||{};PB.ask('Confirm one-time reduced payment',[{n:'acct',l:'Creditor account',opts:options()},{n:'due',l:'Agreement due date',t:'date',v:p.due},{n:'original',l:'Original statement minimum (optional)',t:'number',v:p.minimum},{n:'required',l:'Approved required amount for this cycle',t:'number',v:p.reduced},verified],v=>{
  if(v.verify!=='yes')return false;try{applyReduced(debts().find(a=>a.id===v.acct),v.due,Number.isNaN(v.original)?null:v.original,v.required);finish('One-time arrangement saved. No recurring obligation was created.');}catch(e){alert(e.message);return false;}
});};
views.inbox=render;
PB.NAV.push(['inbox','Inbox','report']);
const oldFix=views.fix;
views.fix=()=>oldFix()+(ui.fixAcct?'':'<div class="card" style="margin-top:12px"><h3>Financial inbox</h3><p class="sub">Review a creditor notice and reconcile it with your recovery plan.</p><button class="btn" data-go="inbox">Open inbox</button></div>');
const oldSetS=PB.setS;
PB.setS=v=>{preview=null;ui.inboxMsg='';oldSetS(v);};
PB.inbox={parse,day,applyPayment,applyStatement,applyReduced};
})();