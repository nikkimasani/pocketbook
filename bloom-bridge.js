(() => {
 if(new URLSearchParams(location.search).get('bloom')!=='1')return
 const focus=location.hostname.startsWith('focus-nook.')
 const origins=['https://toolbox-nine-eta.vercel.app','https://nikkis-toolbox-cloudflare.pages.dev','https://bloom.toolbox.invalid']
 let origin;try{origin=new URL(document.referrer).origin}catch{}
 const box=document.createElement('aside')
 box.style.cssText='position:fixed;z-index:2147483646;bottom:18px;right:12px;padding:16px;max-width:min(340px,90vw);background:#232035;color:white;box-shadow:0 6px 30px #0005;border-radius:16px;font:15px/1.5 system-ui;box-sizing:border-box'
 const label=document.createElement('div'),code=document.createElement('input')
 code.readOnly=true;code.hidden=true;code.style.cssText='width:100%;box-sizing:border-box;color:black;background:white'
 label.textContent=focus?'Share today’s focus minutes with Bloom?':'Unlock Pocketbook to share your combined goal totals with Bloom. No transactions or account names are included.'
 box.append(label,code)
 function btn(name,handler){let b=document.createElement('button');b.type='button';b.textContent=name;b.onclick=handler;b.style.cssText='font:14px system-ui;padding:10px;background:#e5d9ff;border:0;border-radius:10px;color:#281e39;margin:10px 5px 0 0;cursor:pointer';box.append(b)}
 btn('Review totals',()=>{
 let dt=new Date(),day=[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-')
 let value
 if(focus){let x=Number(JSON.parse(localStorage.getItem('focus_nook_history')||'{}')[day]||0);value='BloomFocus|'+day+'|'+x;label.textContent=x+' focus minutes today.'}
 else{let state=window.PB?.S?.();if(!state||state.sample||!state.goals?.length){label.textContent='Open your own saved goals first.';return}
 let total=k=>state.goals.reduce((s,g)=>s+(Number(g[k])||0),0).toFixed(2)
 label.textContent='Saved $'+total('saved')+' of $'+total('target')+'.';value='BloomSavings|'+day+'|'+total('saved')+'|'+total('target')}
 if(window.opener&&origins.includes(origin)){if(confirm(label.textContent+' Send these totals to Bloom?')){window.opener.postMessage(value,origin);label.textContent='Sent. Return to Bloom.'}}
 else{label.textContent+=' Copy this code into Bloom → Connected apps.';code.hidden=false;code.value=value;code.select()}
 })
 btn('Close',()=>box.remove());document.body.append(box)
})()
