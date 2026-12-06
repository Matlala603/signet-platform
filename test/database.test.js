/* Runs the real SQL on PostgreSQL. Set TEST_DATABASE_URL to an empty, disposable database. */
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const url=process.env.TEST_DATABASE_URL;
test('database: schema, coupons, phone transfer and email sign-in',{skip:!url&&'TEST_DATABASE_URL is not set'},async t=>{
  const db=require('./pg-shim').pool(url),api=path.join(__dirname,'..','monarch-api');
  const q=(s,p)=>db.query(s,p).then(r=>r.rows);
  const{createPayment}=require(api+'/lib/coupon'),E=require(api+'/lib/email'),{movePhone}=require(api+'/lib/accounts');
  t.after(()=>db.end());
  const schema=fs.readFileSync(api+'/schema.sql','utf8');
  const apply=()=>db.query(schema.replace(/;\s*$/,''),Object.assign([],{raw:true}));
  await apply();await apply();
  const user=async(h,extra={})=>(await q('insert into users(device_hash,tier,expires_at,trial_granted) values($1,$2,now(),$3) returning id',[h,'standard',extra.trial!==false]))[0].id;
  const a=await user('hash-a',{trial:false}),b=await user('hash-b');

  await q("insert into coupons(code,percent,max_uses) values('ONE',50,1)");
  const order={kind:'plan',ref:'premium',amount:9900,coupon:'one',token:'t1'};
  assert.equal((await createPayment(db,{...order,userId:a})).amount,4950);
  assert.ok((await createPayment(db,{...order,userId:b,token:'t2'})).error);
  assert.ok((await createPayment(db,{...order,userId:a,token:'t3'})).id);
  assert.equal((await db.query("update coupons set used=used+1 where code=$1 and (max_uses=0 or used<max_uses)",['ONE'])).rowCount,1);
  assert.equal((await db.query("update coupons set used=used+1 where code=$1 and (max_uses=0 or used<max_uses)",['ONE'])).rowCount,0);

  let code;const ctx={q,pool:db,salt:'s'.repeat(32),trialDays:3,send:async(to,c)=>{code=c}};
  assert.equal((await E.startCode(ctx,a,'me@x.com')).ok,true);
  assert.equal((await E.startCode(ctx,a,'me@x.com')).status,429);
  const wrong=code==='000000'?'111111':'000000';
  assert.match((await E.verifyCode(ctx,a,'me@x.com',wrong)).error,/not correct/);
  assert.equal((await q('select attempts from otps'))[0].attempts,1);
  assert.ok((await E.verifyCode(ctx,b,'me@x.com',code)).error,'a code only works for the member who asked');
  assert.deepEqual(await E.verifyCode(ctx,a,'me@x.com',code),{userId:a});
  const state=async id=>(await q('select email,trial_granted,device_hash,expires_at>now()+interval \'2 days\' as running from users where id=$1',[id]))[0];
  assert.deepEqual(await state(a),{email:'me@x.com',trial_granted:true,device_hash:'hash-a',running:true});
  assert.ok((await E.verifyCode(ctx,a,'me@x.com',code)).error,'codes are single use');

  const fresh=await user('hash-new',{trial:false});
  await E.startCode(ctx,fresh,'me@x.com');
  assert.deepEqual(await E.verifyCode(ctx,fresh,'me@x.com',code),{userId:a});
  assert.equal((await state(a)).device_hash,'hash-new');
  assert.equal(await state(fresh),undefined);

  const guess=await user('hash-g');await E.startCode(ctx,guess,'other@x.com');
  for(let i=0;i<5;i++)await E.verifyCode(ctx,guess,'other@x.com',code==='000000'?'111111':'000000');
  assert.match((await E.verifyCode(ctx,guess,'other@x.com',code)).error,/expired/);

  const payer=await user('hash-p');await q("insert into payments(user_id,kind,ref,amount_cents,status,token) values($1,'plan','standard',4900,'complete','t9')",[payer]);
  const c=await db.connect();await c.query('begin');
  assert.match(await movePhone(c,b,payer),/own purchases/);await c.query('rollback');c.release();
});
