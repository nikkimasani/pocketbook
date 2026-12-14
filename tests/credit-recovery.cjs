// Run with: node tests/credit-recovery.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
let seq=0,state={sample:false,accounts:[{id:'bank',name:'Example Bank card 1111',type:'credit',balance:460,sfid:'linked'}],txns:[],budgets:{},goals:[],credit:{history:[]}};
const PB={S:()=>state,setS:s=>state=s,blank:()=>({accounts:[],txns:[],budgets:{},goals:[],credit:{history:[]}}),save:()=>{},render:()=>{},esc:s=>String(s??''),money:n=>String(n),uid:()=> 't'+(++seq),today:()=> '2026-01-13',isDebt:a=>['credit','loan'].includes(a.type),ui:{},views:{credit:()=>''},actions:{},CATS:['Other'],guess:()=> 'Other',ask:()=>{},$:()=>null};
for(const name of ['fix.js','import.js','report.js']) new Function('window','document',fs.readFileSync(path.join(__dirname,'..',name),'utf8'))({PB},{getElementById:()=>null});
assert.equal(PB.fix.offerTotal({type:'one_time_reduced',today:15,inst:15,count:1}),15);
assert.equal(PB.fix.offerTotal({type:'fixed_payment',today:13,inst:13,count:6,initialIncluded:true}),78);
assert.equal(PB.fix.offerTotal({type:'fixed_payment',today:13,inst:13,count:6}),null);
assert.equal(PB.fix.offerTotal({type:'fixed_payment',today:13,inst:13,count:6,initialIncluded:false}),91);
const input={pocketbook_import:1,accounts:[{name:'Example Bank card 1111',type:'credit',balance:500,bureau_balance:500,as_of:'2026-01-01',status:'late60'},{name:'Same Lender',type:'credit',balance:300,opened_year:2021},{name:'Same Lender',type:'credit',balance:400,opened_year:2020}],obligations:[{account:'Example Bank card 1111',due_date:'2026-01-12',statement_amount:100,required_amount:15}],transactions:[{account:'Example Bank card 1111',date:'2026-01-12',description:'Payment',amount:-15,payment_status:'posted',obligation_due_date:'2026-01-12'}]};
for(let i=0;i<2;i++)PB.importTools.apply(PB.importTools.plan(input),false);
assert.equal(state.accounts[0].balance,460);
assert.equal(state.accounts.length,3);
assert.equal(PB.fix.F().obls.length,1);
assert.equal(state.txns.length,1);
assert.equal(PB.fix.F().pays.length,1);
assert.equal(PB.fix.payState(PB.fix.F().obls[0]),'posted');
assert.equal(PB.fix.remaining(PB.fix.F().obls[0]),0);
assert.equal(state.accounts[0].fx.status,'late60');
const report={pocketbook_report:1,as_of:'2026-01-05',tradelines:[{name:'Example Bank',kind:'card',status:'open',balance:null},{name:'Unlinked Lender',kind:'personal',status:'chargeoff',balance:900}],inquiries:[]};
PB.ui.rep.text=JSON.stringify(report);PB.actions.repImport();
assert.equal(state.report.tradelines[0].balance,null);
assert.equal(state.accounts.length,3);
report.as_of='2026-01-12';report.tradelines[1].balance=890;
PB.ui.rep.text=JSON.stringify(report);PB.actions.repImport();
assert.equal(state.reportHistory.length,1);
PB.ui.rep.text=JSON.stringify(report);PB.actions.repImport();
assert.equal(state.reportHistory.length,1);
console.log('Credit recovery foundation tests passed.');
PB.NAV=[];new Function('window','document',fs.readFileSync(path.join(__dirname,'..','inbox.js'),'utf8'))({PB},{getElementById:()=>null});
const ib=PB.inbox;
const notice=ib.parse('A payment in the amount of $12.50 posted to your Example Visa account (ending in 1111) on 01/12/26.');
assert.equal(notice.payment,12.5);assert.equal(notice.postedDate,'2026-01-12');assert.equal(notice.last4,'1111');
const stmt=ib.parse('Statement Balance $609.17 Minimum Amount Due $172.00 Payment Due Date 01/28/2026');
assert.equal(stmt.balance,609.17);assert.equal(stmt.minimum,172);assert.equal(stmt.due,'2026-01-28');
assert.equal(ib.day('02/30/2026'),null);
assert.equal(ib.parse('Your payment will be posted soon').postedDate,null);
const bank=state.accounts[0],ob=ib.applyReduced(bank,'2026-01-12',100,15);
assert.equal(ob.required,15);
assert.equal(PB.fix.findCase(bank.id).offers[0].state,'fulfilled');
assert.equal(ib.applyPayment(bank,ob,15,'2026-01-12'),false);
assert.equal(bank.balance,460);
const next=ib.applyStatement(bank,'2026-01-28',50,480);
assert.equal(next.statement,50);assert.equal(next.statementBalance,480);assert.equal(bank.balance,460);
ib.applyReduced(bank,'2026-01-28',50,12);
assert.equal(next.required,12);
assert.equal(ib.applyPayment(bank,next,12,'2026-01-13'),true);
assert.equal(PB.fix.remaining(next),0);
assert.equal(ib.applyPayment(bank,next,12,'2026-01-13'),false);
console.log('Financial inbox regression tests passed.');

const historical=PB.creditReport.normalize({pocketbook_report:1,as_of:'2026-01-01',bureau:'EX',scores:[{score:650,date:'2026-01-01',model:'Example score model',bureau:'EX'}],tradelines:[{name:'Example card',kind:'card',status:'open',balance:200,current_status:'late60',payment_history:[{period:'2025-11',status:'OK'},{period:'2025-12',status:'60Late'}]}],inquiries:null});
assert.equal(historical.bureau,'EX');
assert.equal(historical.scores[0].model,'Example score model');
assert.equal(historical.inquiriesKnown,false);
assert.equal(historical.tradelines[0].paymentHistory.length,2);
assert.equal(PB.creditReport.paymentHistory(historical.tradelines[0]).includes('60Late'),true);
assert.equal(PB.creditReport.fromFinance({accounts:[]}).inquiries,null);
console.log('Credit history regression tests passed.');

async function testBankSync(){
  const bank=state.accounts[0];bank.sfid='sf-1';bank.type='checking';bank.balance=100;bank.asOf=1768000000;bank.raw=100;
  state.sf={url:'fixture',last:0};state.txns=[];
  let response={connections:[{conn_id:'bank',name:'Example Bank'}],errlist:[],accounts:[{id:'sf-1',conn_id:'bank',name:'Checking 1111',balance:'100',currency:'USD','available-balance':'75','balance-date':1768000000,transactions:[]}]};
  PB.fn=async()=>response;
  new Function('window','document',fs.readFileSync(path.join(__dirname,'..','connect.js'),'utf8'))({PB},{getElementById:()=>null});
  let r=await PB.simplefin.sync(false);
  assert.equal(r.summary.includes('No newer balances'),true);
  assert.equal(bank.balance,100);assert.equal(bank.balanceAvailable,75);
  response.accounts[0].balance='200';response.accounts[0]['balance-date']=1768003600;
  r=await PB.simplefin.sync(false);assert.equal(bank.balance,200);assert.equal(r.summary.includes('1 newer bank timestamp'),true);
  response.accounts[0].balance='10';response.accounts[0]['balance-date']=1768000000;
  await PB.simplefin.sync(false);assert.equal(bank.balance,200);
  response.accounts=[];response.errlist=[{code:'con.auth',msg:'Authentication required'}];
  r=await PB.simplefin.sync(false);assert.equal(bank.sfMissing,true);assert.equal(bank.balance,200);assert.equal(r.errs.length,1);
  console.log('Bank snapshot freshness tests passed.');
}

function testRecordRepair(){
 PB.fix.repairPayments();
 const example={id:'newcard',name:'Example creditor',type:'credit',balance:300,fx:{status:'late60',asOf:'2026-01-01'}};
 state.accounts.push(example);
 const f=PB.fix.F(),o={id:'oldcycle',acct:example.id,due:'2026-01-12',required:15,statement:100};f.obls.push(o);
 PB.fix.getCase(example.id).offers.push({id:'oldoffer',type:'one_time_reduced',today:15,state:'received'});
 state.txns.push({id:'oldtxn',acct:example.id,date:'2026-01-12',amount:-15,cat:'Other',desc:'Example creditor one-time reduced payment confirmed posted'});
 assert.equal(PB.fix.repairPayments(),2);assert.equal(PB.fix.remaining(o),0);assert.equal(PB.fix.repairPayments(),0);
 assert.equal(PB.fix.findCase(example.id).offers[0].state,'fulfilled');
 assert.equal(PB.fix.issues().some(x=>x.acct===example.id&&['DELINQUENCY','PAYMENT_AT_RISK'].includes(x.code)),false);
 assert.equal(example.fx.status,'late60');
 const src=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');const merge=new Function(src.slice(src.indexOf('function mergeAccounts('),src.indexOf('function netWorth()'))+';return mergeAccounts;')();
 const x={accounts:[{id:'linked',name:'Example checking',type:'checking',balance:100,sfid:'a'},{id:'manual',name:'Example checking',type:'checking',balance:100}],txns:[{acct:'manual'}]};
 merge(x,'linked','manual');assert.equal(x.accounts.length,1);assert.equal(x.accounts[0].balance,100);assert.equal(x.txns[0].acct,'linked');
 console.log('Existing record repair tests passed.');
}


function testClassification(){
 const src=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 const repair=new Function(src.slice(src.indexOf('const knownCardName'),src.indexOf('function sample()'))+';return repairAccountTypes;')();
 const s={accounts:[{id:'a',name:'Capital One Savor (1111)',type:'checking',balance:-500,raw:-500},{id:'b',name:'Capital One Platinum (2222)',type:'checking',balance:-460},{id:'c',name:'Capital One 360 Checking (3333)',type:'checking',balance:-25},{id:'d',name:'Capital One Savor',type:'checking',balance:10,userTypeLocked:true}]};
 assert.equal(repair(s),2);assert.equal(s.accounts[0].type,'credit');assert.equal(s.accounts[0].balance,500);assert.equal(s.accounts[1].balance,460);assert.equal(s.accounts[2].balance,-25);assert.equal(s.accounts[3].type,'checking');assert.equal(repair(s),0);
 const body=src.slice(src.indexOf('function creditFactors()'),src.indexOf('const band ='));
 const factors=new Function('S','utilization','money','isDebt',body+';return creditFactors();')({accounts:[{type:'credit',fx:{status:'late60'}}],credit:{missed:0,inquiries:0}},()=>({pct:null}),String,a=>a.type==='credit');
 assert.equal(factors.find(x=>x.n==='Payment history').v,'Reported delinquencies');assert.equal(factors.find(x=>x.n==='Payment history').g,'–');assert.equal(factors.find(x=>x.n==='Hard inquiries').v,'Unknown');
 console.log('Classification and credit factor tests passed.');
}

testBankSync().then(testRecordRepair).then(testClassification).catch(e=>{console.error(e);process.exitCode=1;});
