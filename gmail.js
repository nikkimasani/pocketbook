/* Read-only Gmail, user-authorized foreground sync. No secrets or tokens persisted. */
(() => {
'use strict';
const PB=window.PB;if(!PB)return;
const {esc,actions,views}=PB,S=()=>PB.S();
const scope='https://www.googleapis.com/auth/gmail.readonly';
const validClient=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(v);
const QUERY='newer_than:30d {from:creditkarma.com from:experian.com from:creditwise.com from:equifax.com from:transunion.com from:capitalone.com from:missionlane.com from:merrickbank.com from:creditonebank.com from:firstpremier.com from:revvi.com from:indigocard.com from:milestonegoldcard.com} {subject:credit subject:payment subject:statement subject:hardship subject:balance subject:alert subject:inquiry subject:collection}';
let token=null,expires=0,rows=[],msg='',busy=false,generation=0,last=0,timer=null;
const active=()=>PB.isOpen?.()&&token&&Date.now()<expires-60000;
function clear(){generation++;token=null;expires=0;rows=[];msg='';busy=false;last=0;if(timer)clearInterval(timer);timer=null;}
function ensure(g,s){if(g!==generation||s!==S()||!PB.isOpen?.())throw Error('Session closed.');}
function load(){if(window.google?.accounts?.oauth2)return Promise.resolve();return new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.onload=resolve;script.onerror=()=>reject(Error('Google authorization could not load. Open Pocketbook in Safari or Chrome.'));document.head.appendChild(script);});}
async function request(path,access){
 const r=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{headers:{Authorization:'Bearer '+access},cache:'no-store',referrerPolicy:'no-referrer'});
 if(!r.ok)throw Error(r.status===401?'Gmail authorization expired. Connect again.':r.status===403?'Gmail permission or API access is missing. Check Google Cloud setup.':'Gmail request failed ('+r.status+').');
 return r.json();
}
function headers(m){return Object.fromEntries((m.payload?.headers||[]).map(h=>[h.name.toLowerCase(),h.value]));}
function decode(s){if(!s)return '';const b=s.replace(/-/g,'+').replace(/_/g,'/');return new TextDecoder().decode(Uint8Array.from(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')),c=>c.charCodeAt(0)));}
function plain(p){if(!p||p.filename)return '';if(p.mimeType==='text/plain'&&p.body?.data)return decode(p.body.data);return (p.parts||[]).map(plain).filter(Boolean).join('\n');}
function classify(s){if(/credit score|credit report|hard inquiry|credit monitoring|new inquiry|new account|collection|credit alert/i.test(s))return 'Credit';if(/payment|statement|hardship|past due|fee waiver/i.test(s))return 'Fix';return 'Review';}
function normalize(m){const h=headers(m),subject=String(h.subject||'(No subject)').slice(0,180),sender=String(h.from||'Unknown sender').slice(0,150),n=Number(m.internalDate);return {id:String(m.id),subject,sender,date:Number.isFinite(n)&&n>0?new Date(n).toISOString().slice(0,10):null,kind:classify(subject)};}
async function refresh(){
 if(!active()||busy)return;busy=true;msg='Checking selected financial emails…';PB.render();
 const g=generation,s=S(),access=token;
 try{
 const ids=[];let page=null;do{const q=new URLSearchParams({q:QUERY,maxResults:'50'});if(page)q.set('pageToken',page);const p=await request('messages?'+q,access);ensure(g,s);for(const m of p.messages||[])ids.push(m.id);page=p.nextPageToken;}while(page&&ids.length<50);
 const out=[];for(const id of [...new Set(ids)].slice(0,50)){const q=new URLSearchParams({format:'metadata'});q.append('metadataHeaders','From');q.append('metadataHeaders','Subject');const m=await request('messages/'+encodeURIComponent(id)+'?'+q,access);ensure(g,s);out.push(normalize(m));}
 rows=out;last=Date.now();msg=rows.length+' matching notices in the last 30 days (up to 50). Review before applying. No full credit report retrieved.';
 }catch(e){if(g===generation)msg=e.message;}finally{if(g===generation){busy=false;PB.render();}}
}
actions.gmailConfigure=()=>PB.ask('Gmail personal access',[{n:'client',l:'Google OAuth web client ID (not a secret)',v:S().gmailClientId||''}],v=>{if(!validClient(v.client))return false;clear();S().gmailClientId=v.client;PB.save();PB.render();});
actions.gmailConnect=async()=>{if(!PB.isOpen?.()||busy)return;const id=S().gmailClientId;if(!validClient(id))return actions.gmailConfigure();const g=generation,s=S();try{await load();ensure(g,s);const c=window.google.accounts.oauth2.initTokenClient({client_id:id,scope,include_granted_scopes:false,callback:r=>{if(g!==generation||s!==S()||!PB.isOpen?.())return;if(r.error||!r.access_token){msg='Google authorization was not granted.';PB.render();return;}token=r.access_token;expires=Date.now()+Number(r.expires_in||0)*1000;if(timer)clearInterval(timer);timer=setInterval(()=>{if(!active()){clearInterval(timer);timer=null;return;}if(document.visibilityState==='visible'&&!document.querySelector('dialog[open]')&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')&&Date.now()-last>15*60000)refresh();},60000);refresh();},error_callback:()=>{if(g===generation){msg='Google sign-in did not open. Try Safari or Chrome.';PB.render();}}});c.requestAccessToken({prompt:'select_account'});}catch(e){if(g===generation){msg=e.message;PB.render();}}};
actions.gmailSync=()=>refresh();
actions.gmailDisconnect=()=>{const t=token;clear();if(t&&window.google?.accounts?.oauth2)window.google.accounts.oauth2.revoke(t,()=>{});delete S().gmailClientId;PB.save();PB.render();};
actions.gmailReview=async el=>{const row=rows.find(x=>x.id===el.dataset.id);if(!row||!active()||busy)return;const g=generation,s=S(),access=token;busy=true;try{const m=await request('messages/'+encodeURIComponent(row.id)+'?format=full',access);ensure(g,s);const body=plain(m.payload);if(!body){msg='No plain-text body available. Open the original notice in Gmail and paste a redacted copy.';return;}PB.go('inbox');const input=document.getElementById('inboxText');if(input){input.value=body.slice(0,100000);PB.actions.inboxParse();}msg='Notice extracted locally. Verify sender, amounts and dates before saving.';}catch(e){if(g===generation)msg=e.message;}finally{if(g===generation){busy=false;PB.render();}}};
function card(){
 const configured=validClient(S().gmailClientId),connected=!!active();
 return '<div class="card" style="margin-bottom:12px"><h3>Gmail financial notices</h3><p><b>'+esc(connected?'Authorized for this session':configured?'Authorization needed':'Google setup required')+'</b></p><p class="sub">Read-only access to matching financial notices. Google grants mailbox read permission; Pocketbook restricts its own searches. Only message headers are loaded until you select Review. No email is sent or deleted. Checks every 15 minutes while visible and unlocked, only while the token is valid. No background or push monitoring.</p><div class="tools"><button class="btn" data-act="'+(configured?'gmailConnect':'gmailConfigure')+'">'+(configured?'Authorize Gmail':'Configure Google client')+'</button>'+(connected?'<button class="btn ghost" data-act="gmailSync">Sync notices</button>':'')+(configured?'<button class="btn ghost" data-act="gmailDisconnect">Disconnect</button>':'')+'</div><details style="margin-top:10px"><summary>One-time Google setup</summary><p>Enable Gmail API in your own Google Cloud project, configure personal use if available, create a Web application OAuth client and add this authorized JavaScript origin: <b>'+esc(location.origin)+'</b>. Enter only the client ID above. <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer">Google Auth Platform</a></p></details>'+(msg?'<p class="sub">'+esc(msg)+'</p>':'')+rows.map(r=>'<div class="row"><div class="l wrap"><b>'+esc(r.subject)+'</b><span>'+esc(r.kind+' · '+(r.date||'Date unknown')+' · '+r.sender)+'</span></div><button class="btn ghost" data-act="gmailReview" data-id="'+esc(r.id)+'">Review</button></div>').join('')+'</div>';
}
const old=views.inbox;views.inbox=()=>card()+old();
const oldAlerts=views.alerts;views.alerts=()=>'<div class="card" style="margin-bottom:12px"><h3>Gmail notice feed</h3><p class="sub">'+esc(active()?rows.length+' matching email notices available':'Gmail not authorized for this session')+'</p><button class="btn" data-go="inbox">Open financial inbox</button></div>'+oldAlerts();
const prior=PB.setS;PB.setS=v=>{clear();prior(v);};
PB.gmail={validClient,normalize,classify,plain,clear};
})();