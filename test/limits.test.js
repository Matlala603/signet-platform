const test=require('node:test'),assert=require('node:assert');
const {trialDays,signupLimit}=require('../monarch-api/lib/limits'),{createPayment}=require('../monarch-api/lib/coupon');

test('trial length is validated',()=>{
  assert.deepEqual([undefined,'','abc','-1','0','7','91'].map(trialDays),[3,3,3,3,0,7,3]);
});
test('new-phone limit is per address and resets daily',()=>{
  let t=0;const l=signupLimit('2',()=>t);
  assert.deepEqual([l.take('a'),l.take('a'),l.take('a'),l.take('b')],[true,true,false,true]);
  t=86400000;assert.ok(l.take('a'));
  const off=signupLimit('0');for(let i=0;i<50;i++)assert.ok(off.take('a'));
});
function fakePool(coupon,pending){
  const log=[];
  return{log,connect:async()=>({release(){log.push('release')},query:async(s)=>{log.push(s);
    if(s.startsWith('select * from coupons'))return{rows:coupon?[coupon]:[]};
    if(s.startsWith('select count'))return{rows:[{n:pending}]};
    if(s.startsWith('insert'))return{rows:[{id:9}]};
    return{rows:[]}}})};
}
const order={userId:1,kind:'plan',ref:'premium',amount:9900,coupon:' half ',token:'t'};
test('coupon is locked and reserved uses are counted',async()=>{
  const ok=fakePool({percent:50,max_uses:2,used:1},0);
  assert.deepEqual(await createPayment(ok,order),{id:9,amount:4950});
  assert.ok(ok.log.some(s=>/for update/.test(s))&&ok.log.includes('commit')&&ok.log.includes('release'));
  const full=fakePool({percent:50,max_uses:2,used:1},1);
  assert.ok((await createPayment(full,order)).error);
  assert.ok(full.log.includes('rollback')&&!full.log.some(s=>s.startsWith('insert')));
  assert.ok((await createPayment(fakePool(null,0),order)).error);
  assert.deepEqual(await createPayment(fakePool(null,0),{...order,coupon:''}),{id:9,amount:9900});
});
