// node tests/gmail-sync.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let state={gmailClientId:'example.apps.googleusercontent.com'};
const PB={S:()=>state,setS:s=>state=s,isOpen:()=>true,views:{inbox:()=>'',alerts:()=>''},actions:{},esc:s=>String(s),save:()=>{},render:()=>{}};
new Function('window','location','atob','TextDecoder',fs.readFileSync(path.join(__dirname,'..','gmail.js'),'utf8'))({PB},{origin:'https://example.org'},atob,TextDecoder);
assert.equal(PB.gmail.validClient('example.apps.googleusercontent.com'),true);
assert.equal(PB.gmail.validClient('secret'),false);
assert.equal(PB.gmail.classify('Your credit score changed'),'Credit');
assert.equal(PB.gmail.classify('Your payment posted'),'Fix');
assert.equal(PB.gmail.classify('Other notice'),'Review');
const m=PB.gmail.normalize({id:'m1',internalDate:'1767225600000',payload:{headers:[{name:'From',value:'Example <test@example.org>'},{name:'Subject',value:'Payment posted'}]}});
assert.equal(m.id,'m1');assert.equal(m.kind,'Fix');assert.equal(m.date,'2026-01-01');
assert.equal(PB.gmail.plain({mimeType:'text/plain',body:{data:'SGVsbG8'}}),'Hello');
assert.equal(PB.gmail.plain({mimeType:'text/plain',filename:'attachment.txt',body:{data:'SGVsbG8'}}),'');
assert.equal(PB.gmail.plain({mimeType:'text/html',body:{data:'SGVsbG8'}}),'');
assert.equal(PB.gmail.plain({mimeType:'multipart/alternative',parts:[{mimeType:'text/plain',body:{data:'SGVsbG8'}}]}),'Hello');
PB.setS({});assert.equal(PB.views.inbox().includes('Google setup required'),true);
console.log('Gmail parser and session-state tests passed.');