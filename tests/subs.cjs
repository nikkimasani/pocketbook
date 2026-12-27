// node tests/subs.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const PB={};new Function('window',fs.readFileSync(path.join(__dirname,'..','subs.js'),'utf8'))({PB});
const now=Date.parse('2026-12-26T12:00:00Z'),T=(desc,amount,cat,...dates)=>dates.map(date=>({desc,amount,cat,date}));
const names=x=>PB.subs.find(x,now).map(r=>r.name);
const monthly=['2026-10-05','2026-11-05','2026-12-05'];
const n=PB.subs.find([...T('NETFLIX.COM 0423 CA',-15.49,'Fun',...monthly.slice(0,2)),...T('Netflix.com 0523 CA',-17.99,'Fun',monthly[2])],now);
assert.equal(n.length,1);assert.equal(n[0].year.toFixed(2),'215.88');assert.equal(n[0].up.toFixed(2),'2.50');
assert.deepEqual(names(T('Coffee shop',-6,'Shopping','2026-12-01','2026-12-04','2026-12-20')),[],'uneven visits are not a subscription');
assert.deepEqual(names(T('Old gym',-30,'Fun','2026-06-05','2026-07-05','2026-08-05')),[],'a stopped charge drops off');
assert.deepEqual(names(T('Department store',-20,'Shopping','2026-10-05').concat(T('Department store',-140,'Shopping','2026-11-05'),T('Department store',-65,'Shopping','2026-12-05'))),[],'very different amounts are shopping');
assert.deepEqual(names(T('Paycheck',3400,'Income',...monthly)),[]);
assert.equal(PB.subs.find(T('Electric bill',-88,'Utilities',...monthly),now)[0].bill,true);
assert.deepEqual(PB.subs.find([],now),[]);
console.log('subs ok');
