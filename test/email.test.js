const test=require('node:test'),assert=require('node:assert');
const E=require('../monarch-api/lib/email');

test('addresses for the same mailbox share one key',()=>{
  assert.equal(E.normalise(' Jo.Hn+x@GoogleMail.com '),'john@gmail.com');
  assert.equal(E.normalise('a.b+1@work.co.za'),'a.b@work.co.za');
  for(const bad of['','a','a@b','+x@gmail.com','a b@c.com','a@b.com\nbcc:x@y.com'])assert.equal(E.normalise(bad),'');
});
test('mail goes to Resend only when configured',async()=>{
  assert.equal(E.sender({}),null);
  let sent;const send=E.sender({RESEND_API_KEY:'k',MAIL_FROM:'M <a@b.com>'},async(url,o)=>{sent={url,...o};return{ok:true}});
  await send('x@y.com','123456');
  assert.equal(sent.url,'https://api.resend.com/emails');assert.equal(sent.headers.Authorization,'Bearer k');
  assert.deepEqual(JSON.parse(sent.body).to,['x@y.com']);
  await assert.rejects(E.sender({RESEND_API_KEY:'k',MAIL_FROM:'a@b.com'},async()=>({ok:false,status:403}))('x@y.com','1'),/403/);
});
