/* Local, dated financial activity. No provider credentials, background monitoring or network calls. */
(() => {
'use strict';
const PB=window.PB;if(!PB)return;
const S=()=>PB.S(), {esc,money,views,actions,ui}=PB;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const norm=v=>String(v||'').trim().toLowerCase().replace(/\s+/g,' ');
const bureau=b=>({EX:'Experian',EQ:'Equifax',TU:'TransUnion'})[b]||'Unknown bureau';
const safeId=t=>t.sourceId?'source:'+t.sourceId:t.accountId?'linked:'+t.accountId:null;
function unique(ts){const m=new Map();for(const t of ts||[]){const id=safeId(t);if(id)m.set(id,m.has(id)?null:t);}return m;}
function build(s, today){
 const events=new Map();
 const add=(key,category,when,title,detail,route)=>{if(!date(when))return;events.set(JSON.stringify(key),{id:JSON.stringify(key),category,when,title,detail,route});};
 const reports=[...(s.reportHistory||[]),...(s.report?[s.report]:[])].filter(r=>r&&!r.sample&&['EX','EQ','TU'].includes(r.bureau)&&date(r.asOf));
 for(const b of ['EX','EQ','TU']){
   const grouped=new Map();
   for(const r of reports.filter(r=>r.bureau===b)){const prior=grouped.get(r.asOf);if(!grouped.has(r.asOf))grouped.set(r.asOf,r);else if(JSON.stringify(prior)!==JSON.stringify(r))grouped.set(r.asOf,null);}
   const sorted=[...grouped.values()].filter(Boolean).sort((a,b)=>a.asOf.localeCompare(b.asOf));
   for(let i=1;i<sorted.length;i++){
     const p=sorted[i-1],r=sorted[i],old=unique(p.tradelines),next=unique(r.tradelines);
     for(const [id,t] of next){if(!t)continue;const prev=old.get(id);
       if(prev){
         if(prev.currentStatus&&t.currentStatus&&prev.currentStatus!==t.currentStatus)add(['status',b,id,r.asOf,prev.currentStatus,t.currentStatus],'Credit',r.asOf,t.name+': reported status changed',prev.currentStatus+' → '+t.currentStatus+' · '+bureau(b)+' snapshot. Confirm current obligations in Fix.','report');
         if(Number.isFinite(prev.limit)&&Number.isFinite(t.limit)&&prev.limit!==t.limit)add(['limit',b,id,r.asOf,prev.limit,t.limit],'Credit',r.asOf,t.name+': reported credit limit changed',money(prev.limit,2)+' → '+money(t.limit,2)+' · '+bureau(b),'report');
         if(prev.status!==t.status&&['collection','chargeoff'].includes(t.status))add(['debt',b,id,r.asOf,t.status],'Credit',r.asOf,t.name+': reported '+t.status,'Review debt identity and ownership before taking action. '+bureau(b),'report');
       }else if(!old.has(id))add(['listed',b,id,r.asOf],'Credit',r.asOf,t.name+': newly listed in imported report','Not proof of a newly opened account. Compare the records and confirm ownership. '+bureau(b),'report');
     }
     if(p.inquiriesKnown===true&&r.inquiriesKnown===true){
       const oldInq=new Set((p.inquiries||[]).filter(q=>date(q.date)&&q.name).map(q=>JSON.stringify([q.date,norm(q.name)])));
       for(const q of r.inquiries||[])if(date(q.date)&&q.name&&!oldInq.has(JSON.stringify([q.date,norm(q.name)])))add(['inq',b,q.date,norm(q.name)],'Credit',r.asOf,'Inquiry newly listed: '+q.name,'Inquiry date '+q.date+' · '+bureau(b)+'. Review if unfamiliar.','report');
     }
   }
 }
 const scoreSets=new Map();
 for(const x of [...reports.flatMap(r=>r.scores||[]),...(s.credit?.history||[])]){
   if(!['EX','EQ','TU'].includes(x.bureau)||!x.model||!date(x.date)||!Number.isInteger(x.score)||x.score<300||x.score>850)continue;
   const key=JSON.stringify([x.bureau,norm(x.model)]);if(!scoreSets.has(key))scoreSets.set(key,new Map());const m=scoreSets.get(key);
   if(!m.has(x.date))m.set(x.date,x);else if(m.get(x.date)?.score!==x.score)m.set(x.date,null);
 }
 for(const [key,dates] of scoreSets){
   const xs=[...dates.values()].filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
   for(let i=1;i<xs.length;i++){const p=xs[i-1],x=xs[i],d=x.score-p.score;if(d)add(['score',key,x.date,p.score,x.score],'Credit',x.date,'Reported score '+(d>0?'increased':'decreased')+' '+Math.abs(d)+' points',p.score+' → '+x.score+' · '+bureau(x.bureau)+' · '+x.model,'credit');}
 }
 const f=s.fix||{}, accounts=new Map((s.accounts||[]).map(a=>[a.id,a]));
 const latest=new Map();for(const p of f.pays||[])if(p.obl&&p.key)latest.set(JSON.stringify([p.obl,p.key]),p);
 for(const o of f.obls||[]){
   const a=accounts.get(o.acct);if(!a)continue;
   const ps=[...latest.values()].filter(p=>p.obl===o.id&&p.state==='posted'&&Number.isFinite(p.amount)&&p.amount>0&&date(p.date));
   const paid=ps.reduce((n,p)=>n+Math.round(p.amount*100),0),need=o.required??o.statement;
   for(const p of ps)add(['payment',o.id,p.key],'Fix',p.date,a.name+': payment posted',money(p.amount,2)+' · recorded payment, not necessarily full account cure.','fix');
   if(Number.isFinite(need)&&need>=0&&paid>=Math.round(need*100)){
     const when=ps.map(p=>p.date).sort().pop();
     if(when)add(['fulfilled',o.id,o.due],'Fix',when,a.name+': payment obligation fulfilled','Remaining required amount '+money(0,2)+' for '+o.due+'. Historical delinquency may remain.','fix');
   }
 }
 return [...events.values()].sort((a,b)=>b.when.localeCompare(a.when)||a.id.localeCompare(b.id));
}
const events=()=>S().sample?[]:build(S(),PB.today());
const read=()=>S().alertRead||{};
const unseen=()=>events().filter(e=>!Object.prototype.hasOwnProperty.call(read(),e.id)).length;
function render(){
 const es=events(),f=ui.alertFilter||'All',list=es.filter(e=>f==='All'||f===e.category);
 return '<div class="pagehead"><h1>Alerts</h1><button class="btn ghost" data-act="alertsReadAll">Mark all read</button></div>'+
 '<div class="card" style="margin-bottom:12px"><h3>Credit monitoring connection</h3><p><b>Direct bureau monitoring · Not connected</b></p><p class="sub">Live bureau monitoring requires approved API access, identity verification and your consent. No direct bureau refresh or push alerts are active. This feed compares saved reports and verified Fix payments.</p><p><a href="https://array.com/" target="_blank" rel="noopener noreferrer">Array website</a> · <a href="https://docs.array.com/" target="_blank" rel="noopener noreferrer">Developer documentation</a></p><div class="tools"><button class="btn" data-go="report">Import credit report</button><button class="btn ghost" data-go="inbox">Review creditor notice</button></div></div>'+
 '<div class="tools" style="margin-bottom:12px">'+['All','Credit','Fix'].map(x=>'<button class="btn '+(f===x?'':'ghost')+'" data-act="alertsFilter" data-id="'+x+'">'+x+'</button>').join('')+'</div>'+
 '<p class="sub">'+unseen()+' unread · Dates are source dates, not live notification times.</p>'+
 (list.length?list.map((e,i)=>'<div class="card" style="margin-bottom:10px"><div class="sub">'+esc(e.category+' · '+e.when)+(Object.prototype.hasOwnProperty.call(read(),e.id)?' · Read':' · Unread')+'</div><h3>'+esc(e.title)+'</h3><p>'+esc(e.detail)+'</p><div class="tools"><button class="btn ghost" data-go="'+e.route+'">Review</button><button class="btn ghost" data-act="alertsRead" data-id="'+i+'">Mark read</button></div></div>').join(''):'<div class="card"><p>No comparable credit changes or reconciled payments in this view yet. Import dated reports from the same bureau to detect changes.</p></div>');
}
views.alerts=render;
actions.alertsFilter=el=>{ui.alertFilter=['All','Credit','Fix'].includes(el.dataset.id)?el.dataset.id:'All';PB.render();};
actions.alertsRead=el=>{if(S().sample)return;const e=events().filter(e=>!ui.alertFilter||ui.alertFilter==='All'||e.category===ui.alertFilter)[Number(el.dataset.id)];if(!e)return;const r=S().alertRead||(S().alertRead={});r[e.id]=true;PB.save();PB.render();};
actions.alertsReadAll=()=>{if(S().sample)return;const r=S().alertRead||(S().alertRead={});for(const e of events())r[e.id]=true;PB.save();PB.render();};
const previous=views.credit;views.credit=()=>'<div class="card" style="margin-bottom:12px"><h3>Credit monitoring &amp; alerts</h3><p class="sub">Imported reports · '+unseen()+' unread local alerts</p><button class="btn" data-go="alerts">Open alerts</button></div>'+previous();
PB.alerts={build};
})();