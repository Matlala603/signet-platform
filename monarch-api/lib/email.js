'use strict';
/* Optional email sign-in: links a phone to an address with a one-time code, and moves a
   membership to a new phone when the same address is verified again. */
const crypto=require('crypto');
const {movePhone}=require('./accounts');

/* One mailbox, one key: lower case, no +tag, and no dots for Gmail. Codes are sent to this form. */
function normalise(raw){
  const v=String(raw||'').trim().toLowerCase();
  if(v.length>254||!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(v))return '';
  let[name,domain]=v.split('@');name=name.split('+')[0];
  if(domain==='googlemail.com')domain='gmail.com';
  if(domain==='gmail.com')name=name.replace(/\./g,'');
  return name?name+'@'+domain:'';
}
function sender(env,fetcher=fetch){
  if(!env.RESEND_API_KEY||!env.MAIL_FROM)return null;
  return async(to,code)=>{
    const r=await fetcher('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.MAIL_FROM,to:[to],subject:'Your Monarch code',text:`Your Monarch code is ${code}. It expires in 10 minutes. If you did not ask for it, ignore this email.`})});
    if(!r.ok)throw new Error('Email service replied '+r.status);
  };
}
const hash=(salt,userId,email,code)=>crypto.createHash('sha256').update([salt,userId,email,code].join('|')).digest('hex');
const fail=(error,status=400)=>({error,status});

async function startCode({q,send,salt},userId,raw){
  if(!send)return fail('Email sign-in is not set up yet',503);
  const email=normalise(raw);if(!email)return fail('Enter a valid email address');
  const code=String(crypto.randomInt(100000,1000000));
  /* at most one code per address per minute */
  const rows=await q(`insert into otps(email,code,expires_at,attempts) values($1,$2,now()+interval '10 minutes',0)
    on conflict(email) do update set code=$2,expires_at=now()+interval '10 minutes',attempts=0 where otps.expires_at<now()+interval '9 minutes' returning email`,[email,hash(salt,userId,email,code)]);
  if(!rows.length)return fail('A code was just sent. Wait a minute and try again',429);
  try{await send(email,code)}
  catch(e){console.error('Email:',e.message);await q('delete from otps where email=$1',[email]);return fail('The email could not be sent. Try again later',502)}
  return{ok:true,email};
}

/* Returns {userId} for the account this phone now belongs to. */
async function verifyCode({pool,salt,trialDays},userId,raw,code){
  const email=normalise(raw);if(!email||!/^\d{6}$/.test(String(code||'').trim()))return fail('Enter your email and the 6 digit code');
  const c=await pool.connect();
  const stop=async(error,keep)=>{await c.query(keep?'commit':'rollback');return fail(error)};
  try{
    await c.query('begin');
    const{rows:[o]}=await c.query('select code,attempts,expires_at>now() as live from otps where email=$1 for update',[email]);
    if(!o||!o.live||o.attempts>=5)return await stop('That code has expired. Ask for a new one');
    if(o.code!==hash(salt,userId,email,String(code).trim())){
      await c.query('update otps set attempts=attempts+1 where email=$1',[email]);
      return await stop('That code is not correct',true);
    }
    await c.query('delete from otps where email=$1',[email]);
    const{rows:[me]}=await c.query('select * from users where id=$1 for update',[userId]);
    if(!me)return await stop('Sign in again');
    const{rows:[owner]}=await c.query('select id from users where lower(email)=$1 order by id limit 1',[email]);
    if(me.email&&me.email.toLowerCase()!==email)return await stop('This phone is already linked to another email. Contact support to change it');
    let id=me.id;
    if(owner&&owner.id!==me.id){
      const error=await movePhone(c,owner.id,me.id);
      if(error)return await stop(error);
      id=owner.id;
    }else{
      await c.query('update users set email=$2 where id=$1',[me.id,email]);
      if(me.trial_granted===false)await c.query('update users set trial_granted=true,expires_at=greatest(now(),expires_at)+make_interval(days=>$2) where id=$1',[me.id,trialDays]);
    }
    await c.query('commit');
    return{userId:id};
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
}
module.exports={normalise,sender,startCode,verifyCode};
