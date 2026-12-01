require('express-async-errors');
const {sha,migrateDevice}=require('./lib/device'),payfast=require('./lib/payfast');
const express=require('express'),cors=require('cors'),jwt=require('jsonwebtoken'),crypto=require('crypto'),fs=require('fs'),path=require('path'),multer=require('multer'),rateLimit=require('express-rate-limit'),{Pool}=require('pg');
const E=process.env,RANK={standard:1,premium:2,diamond:3};
const {trialDays,signupLimit}=require('./lib/limits'),{createPayment}=require('./lib/coupon'),email=require('./lib/email'),{movePhone}=require('./lib/accounts');
const requiredEnv=['DATABASE_URL','PUBLIC_URL','JWT_SECRET','DEVICE_SALT','ADMIN_KEY','FILE_KEY'];
const missingEnv=requiredEnv.filter(k=>!String(E[k]||'').trim());
if(missingEnv.length)throw new Error('Missing required environment variables: '+missingEnv.join(', '));
if(String(E.JWT_SECRET).length<32)throw new Error('JWT_SECRET must contain at least 32 characters');
if(String(E.DEVICE_SALT).length<32)throw new Error('DEVICE_SALT must contain at least 32 characters');
if(String(E.ADMIN_KEY).length<20)throw new Error('ADMIN_KEY must contain at least 20 characters');
if(!/^[0-9a-fA-F]{64}$/.test(String(E.FILE_KEY)))throw new Error('FILE_KEY must be exactly 64 hexadecimal characters');
if(!/^https:\/\//i.test(String(E.PUBLIC_URL)))throw new Error('PUBLIC_URL must use HTTPS');
/* Set DATABASE_CA (the provider's CA certificate, PEM) to verify the database's identity. */
const pool=new Pool({connectionString:E.DATABASE_CA?E.DATABASE_URL.replace(/[?&]sslmode=[^&]*/,''):E.DATABASE_URL,ssl:E.DATABASE_CA?{ca:E.DATABASE_CA.replace(/\\n/g,'\n'),rejectUnauthorized:true}:{rejectUnauthorized:false}});
if(!E.DATABASE_CA)console.warn('DATABASE_CA is not set: the database certificate is not verified');
const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const UP=E.UPLOAD_DIR||path.join(__dirname,'uploads');fs.mkdirSync(UP,{recursive:true});
const app=express();app.set('trust proxy',1);app.use(cors());app.use(express.json({limit:'256kb'}));app.use(express.urlencoded({extended:true,limit:'256kb'}));
const rank=u=>new Date(u.expires_at)>new Date()?RANK[u.tier]||0:0;
const pub=u=>({id:u.id,email:u.email,tier:u.tier,expires_at:u.expires_at,active:rank(u)>0,trial_pending:u.trial_granted===false,email_enabled:!!mail});
const mail=email.sender(E);
const emailTrial=E.TRIAL_REQUIRES_EMAIL==='1'&&!!mail;
if(E.TRIAL_REQUIRES_EMAIL==='1'&&!mail)console.warn('TRIAL_REQUIRES_EMAIL is ignored until RESEND_API_KEY and MAIL_FROM are set');
const auth=async(req,res,next)=>{try{const t=(req.headers.authorization||'').slice(7);const{id,dh}=jwt.verify(t,E.JWT_SECRET,{algorithms:['HS256']});const[u]=await q('select * from users where id=$1',[id]);if(!u||u.banned||u.device_hash!==dh)return res.status(401).json({error:'Session ended. Sign in again'});req.user=u;next()}catch{res.status(401).json({error:'Sign in required'})}};
/* only failed attempts count, so normal admin work is never locked out */
const adminLim=rateLimit({windowMs:600000,max:30,standardHeaders:false,legacyHeaders:false,skipSuccessfulRequests:true,requestWasSuccessful:(req,res)=>res.statusCode!==401});
const safeEq=(a,b)=>{const A=Buffer.from(String(a)),B=Buffer.from(String(b));return A.length===B.length&&crypto.timingSafeEqual(A,B)};
const admin=(req,res,next)=>{adminLim(req,res,()=>{
  const key=req.headers['x-admin-key']||'';
  if(E.ADMIN_KEY&&key&&safeEq(key,E.ADMIN_KEY))return next();
  res.status(401).json({error:'Forbidden'});
})};

/* ---------- device registration: the phone is the account, no email or code ---------- */
const lim=rateLimit({windowMs:600000,max:40});
const signups=signupLimit(E.NEW_DEVICES_PER_IP_PER_DAY);
app.post('/api/auth/device',lim,async(req,res)=>{
  const d=req.body.device;
  if(!d||!d.id||String(d.id).length<8||String(d.id).length>256)return res.status(400).json({error:'Device could not be verified'});
  if(d.userId!==undefined&&+d.userId!==0)return res.status(403).json({error:'Monarch cannot run in a cloned app or a second space. Use your main profile'});
  const want=String(E.APP_CERT_SHA256||'').toLowerCase().replace(/[^0-9a-f]/g,'');
  if(want&&String(d.cert||'').toLowerCase()!==want)return res.status(403).json({error:'This copy of Monarch is not genuine. Install the official app'});
  // Device identity must depend only on the stable app-scoped Android ID.
  // Manufacturer/model can change after OS updates and must not create duplicate accounts.
  const dh=await migrateDevice(q,E.DEVICE_SALT,d);
  const[known]=await q('select 1 from users where device_hash=$1',[dh]);
  /* Slows scripted trial farming. Only brand-new phones count; returning members are never limited. */
  if(!known&&!signups.take(req.ip))return res.status(429).json({error:'Too many new phones from this network today. Try again tomorrow or contact support'});
  const c=(v,n)=>String(v||'').slice(0,n);
  const[u]=await q(`insert into users(device_hash,tier,expires_at,manufacturer,model,os_version,app_version,platform,last_seen,cert,trial_granted)
    values($1,'standard',now()+make_interval(days=>$8),$2,$3,$4,$5,$6,now(),$7,$9)
    on conflict(device_hash) do update set last_seen=now(),manufacturer=$2,model=$3,os_version=$4,app_version=$5,platform=$6,cert=$7 returning *`,
    [dh,c(d.manufacturer,40),c(d.model,60),c(d.osVersion,20),c(d.appVersion,20),c(d.platform,20),c(d.cert,100),emailTrial?0:trialDays(E.TRIAL_DAYS),!emailTrial]);
  if(u.banned)return res.status(403).json({error:'This device has been suspended'});
  res.json({token:jwt.sign({id:u.id,dh},E.JWT_SECRET,{expiresIn:'365d'}),user:pub(u)});
});
app.get('/api/me',auth,(req,res)=>res.json(pub(req.user)));
/* optional email sign-in */
const mailLim=rateLimit({windowMs:3600000,max:20});
app.post('/api/auth/email/start',mailLim,auth,async(req,res)=>{
  const r=await email.startCode({q,send:mail,salt:E.DEVICE_SALT},req.user.id,req.body.email);
  if(r.error)return res.status(r.status).json({error:r.error});res.json({ok:true,email:r.email});
});
app.post('/api/auth/email/verify',lim,auth,async(req,res)=>{
  const r=await email.verifyCode({pool,salt:E.DEVICE_SALT,trialDays:trialDays(E.TRIAL_DAYS)},req.user.id,req.body.email,req.body.code);
  if(r.error)return res.status(r.status).json({error:r.error});
  const[u]=await q('select * from users where id=$1',[r.userId]);
  res.json({token:jwt.sign({id:u.id,dh:u.device_hash},E.JWT_SECRET,{expiresIn:'365d'}),user:pub(u)});
});

/* ---------- content ---------- */
app.get('/api/plans',async(req,res)=>res.json(await q("select * from plans order by price_cents")));
app.get('/api/announcements',auth,async(req,res)=>res.json(await q('select * from announcements order by id desc limit 20')));
app.get('/api/files',auth,async(req,res)=>{
  const u=req.user;
  const rows=await q(`select f.id,f.title,f.description,f.tier,f.price_cents,f.size,f.created_at,
   (select coalesce(json_object_agg(kind,c),'{}') from (select kind,count(*)::int c from reactions where file_id=f.id group by kind) x) reacts,
   array(select kind from reactions r where r.file_id=f.id and r.user_id=$1) mine,
   exists(select 1 from purchases p where p.file_id=f.id and p.user_id=$1) owned
   from files f order by f.created_at desc`,[u.id]);
  res.json(rows.map(f=>({...f,can:f.owned||rank(u)>=RANK[f.tier]})));
});
app.post('/api/files/:id/react',auth,async(req,res)=>{
  const k=req.body.kind;if(!['heart','flame','star'].includes(k))return res.status(400).json({error:'Unknown reaction'});
  const a=[req.params.id,req.user.id,k];
  const d=await pool.query('delete from reactions where file_id=$1 and user_id=$2 and kind=$3',a);
  if(!d.rowCount)await q('insert into reactions values($1,$2,$3)',a);
  res.json({ok:true});
});
app.get('/api/files/:id/link',auth,async(req,res)=>{
  const[f]=await q('select * from files where id=$1',[req.params.id]);if(!f)return res.status(404).json({error:'File not found'});
  const[p]=await q('select 1 from purchases where user_id=$1 and file_id=$2',[req.user.id,f.id]);
  if(!p&&rank(req.user)<RANK[f.tier])return res.status(403).json({error:'Upgrade your membership or buy this file to download it'});
  res.json({url:`${E.PUBLIC_URL}/dl/${jwt.sign({f:f.id,r:rank(req.user)},E.JWT_SECRET,{expiresIn:'2m'})}`});
});
/* priority lanes: higher tiers keep access when the server is busy */
let active=0;const CAP={0:5,1:20,2:60,3:200};
app.get('/dl/:t',async(req,res)=>{
  let t;try{t=jwt.verify(req.params.t,E.JWT_SECRET,{algorithms:['HS256']})}catch{return res.status(401).send('This link has expired. Go back to Monarch and tap Download again.')}
  if(active>=(CAP[t.r]||5))return res.status(503).send('Servers are busy right now. Premium and Diamond members skip the queue.');
  const[f]=await q('select * from files where id=$1',[t.f]);if(!f)return res.sendStatus(404);
  active++;res.on('close',()=>{active--});
  res.download(path.join(UP,f.path),f.title.replace(/[^\w.-]+/g,'_')+path.extname(f.path));
});

/* ---------- support ---------- */
app.get('/api/tickets',auth,async(req,res)=>res.json(await q('select id,subject,message,reply,status,created_at from tickets where user_id=$1 order by id desc',[req.user.id])));
app.post('/api/tickets',auth,async(req,res)=>{const{subject,message}=req.body;if(!subject||!message)return res.status(400).json({error:'Add a subject and message'});await q('insert into tickets(user_id,subject,message) values($1,$2,$3)',[req.user.id,String(subject).slice(0,120),String(message).slice(0,2000)]);res.json({ok:true})});

/* ---------- payments (PayFast) ---------- */
const PF=()=>`https://${payfast.host(E.PAYFAST_SANDBOX==='1')}/eng/process`;
const sign=pairs=>payfast.sign(pairs,E.PAYFAST_PASSPHRASE);
/* All or nothing: a payment is only marked complete if the membership or purchase was also applied. */
async function fulfil(id){
  const c=await pool.connect();
  try{
    await c.query('begin');
    const{rows:[p]}=await c.query("update payments set status='complete' where id=$1 and status='pending' returning *",[id]);
    if(p){
      /* A free order is only granted if a use is still available. A paid order was already charged the
         discounted price, so it is always honoured. */
      if(p.coupon){
        const free=p.amount_cents<=0;
        const{rowCount}=await c.query('update coupons set used=used+1 where code=$1'+(free?' and (max_uses=0 or used<max_uses)':''),[p.coupon]);
        if(free&&!rowCount)throw Object.assign(new Error('Coupon used up'),{userMessage:'This coupon is invalid or expired',status:400});
      }
      if(p.user_id){
        if(p.kind==='file')await c.query('insert into purchases values($1,$2) on conflict do nothing',[p.user_id,p.ref]);
        else{const{rows:[pl]}=await c.query('select days from plans where tier=$1',[p.ref]);if(!pl)throw new Error('Unknown plan on payment '+id);await c.query("update users set tier=$2,expires_at=greatest(now(),expires_at)+make_interval(days=>$3) where id=$1",[p.user_id,p.ref,pl.days])}
      }
    }
    await c.query('commit');
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
}
app.post('/api/pay',auth,async(req,res)=>{
  const{kind,ref,coupon}=req.body;let amt;
  if(kind==='plan'){const[p]=await q('select * from plans where tier=$1',[ref]);if(!p)return res.status(400).json({error:'Unknown plan'});amt=p.price_cents}
  else if(kind==='file'){const[f]=await q('select * from files where id=$1 and price_cents>0',[ref]);if(!f)return res.status(400).json({error:'This file is not for sale'});amt=f.price_cents}
  else return res.status(400).json({error:'Bad request'});
  const token=crypto.randomBytes(16).toString('hex');
  const order=await createPayment(pool,{userId:req.user.id,kind,ref:String(ref),amount:amt,coupon,token});
  if(order.error)return res.status(400).json({error:order.error});
  const p={id:order.id};amt=order.amount;
  if(amt<=0){await fulfil(p.id);return res.json({done:true})}
  res.json({url:`${E.PUBLIC_URL}/pay/go/${token}`,amount:amt});
});
app.get('/pay/go/:t',async(req,res)=>{
  const[p]=await q("select p.*,u.email from payments p join users u on u.id=p.user_id where token=$1 and status='pending'",[req.params.t]);if(!p)return res.status(404).send('Payment link not found');
  const pairs=[['merchant_id',E.PAYFAST_MERCHANT_ID],['merchant_key',E.PAYFAST_MERCHANT_KEY],['return_url',E.PUBLIC_URL+'/pay/done'],['cancel_url',E.PUBLIC_URL+'/pay/cancel'],['notify_url',E.PUBLIC_URL+'/api/pay/itn'],...(p.email?[['email_address',p.email]]:[]),['m_payment_id',p.id],['amount',(p.amount_cents/100).toFixed(2)],['item_name',p.kind==='plan'?`Monarch ${p.ref} membership`:`Monarch file ${p.ref}`]];
  pairs.push(['signature',sign(pairs)]);
  res.send(`<!doctype html><body onload="document.f.submit()" style="font-family:sans-serif"><form name=f method=post action="${PF()}">${pairs.map(([k,v])=>`<input type=hidden name="${k}" value="${String(v).replace(/"/g,'&quot;')}">`).join('')}</form><p>Opening secure payment...</p></body>`);
});
const page=m=>(req,res)=>res.send(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;text-align:center;padding:30vh 24px"><h2>${m}</h2><p>You can return to Monarch now.</p>`);
app.get('/pay/done',page('Payment received'));app.get('/pay/cancel',page('Payment cancelled'));
/* A non-200 reply makes PayFast retry, so only reply 200 once the notification has been dealt with. */
app.post('/api/pay/itn',async(req,res)=>{
  try{const b=req.body,v=await payfast.verifyItn(b,E);
    if(!v.ok){console.warn('ITN rejected:',v.reason);return res.sendStatus(v.reason==='not complete'?200:400)}
    const[p]=await q("select * from payments where id=$1 and status='pending'",[b.m_payment_id]);
    if(p){
      if((p.amount_cents/100).toFixed(2)!==Number(b.amount_gross).toFixed(2)){console.warn('ITN amount mismatch on payment',p.id);return res.sendStatus(400)}
      await fulfil(p.id);
    }
    res.sendStatus(200);
  }catch(e){console.error('ITN',e.message);res.sendStatus(500)}
});

require('./vpn')({app,q,auth,admin,rank,RANK});
/* ---------- admin ---------- */
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'admin.html')));
const up=multer({storage:multer.diskStorage({destination:UP,filename:(r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).replace(/[^\w.]/g,'').slice(0,12))}),limits:{fileSize:(+E.MAX_UPLOAD_MB||2048)*1048576}});
const T={servers:'id',networks:'id',files:'id',users:'id',announcements:'id',coupons:'code',tickets:'id',plans:'tier',payments:'id'};
const cents=v=>Math.round(parseFloat(v||0)*100)||0;
app.get('/admin/list/:t',admin,async(req,res)=>{const k=Object.hasOwn(T,req.params.t)&&T[req.params.t];if(!k)return res.sendStatus(404);res.json(await q(`select * from ${req.params.t} order by ${k} desc limit 300`))});
app.post('/admin/files',admin,up.single('file'),async(req,res)=>{
  const b=req.body,f=req.file;if(!f||!b.title)return res.status(400).json({error:'Add a title and a file'});
  await q('insert into files(title,description,tier,price_cents,path,size,mime) values($1,$2,$3,$4,$5,$6,$7)',[b.title,b.description||'',RANK[b.tier]?b.tier:'standard',cents(b.price),f.filename,f.size,f.mimetype]);res.json({ok:true});
});
app.patch('/admin/files/:id',admin,async(req,res)=>{const b=req.body;if(RANK[b.tier])await q('update files set tier=$1 where id=$2',[b.tier,req.params.id]);if(b.price!==undefined)await q('update files set price_cents=$1 where id=$2',[cents(b.price),req.params.id]);res.json({ok:true})});
app.delete('/admin/users/:id',admin,async(req,res)=>{const id=+req.params.id;await q('delete from tickets where user_id=$1',[id]);await q('update payments set user_id=null where user_id=$1',[id]);await q('delete from users where id=$1',[id]);res.json({ok:true})});
app.delete('/admin/:t/:id',admin,async(req,res)=>{
  if(!['files','announcements','coupons'].includes(req.params.t))return res.sendStatus(404);
  const[r]=await q(`delete from ${req.params.t} where ${T[req.params.t]}=$1 returning *`,[req.params.id]);
  if(r&&r.path)fs.unlink(path.join(UP,r.path),()=>{});res.json({ok:true});
});
app.post('/admin/announcements',admin,async(req,res)=>{await q('insert into announcements(title,body) values($1,$2)',[req.body.title,req.body.body]);res.json({ok:true})});
app.post('/admin/coupons',admin,async(req,res)=>{const b=req.body;await q('insert into coupons(code,percent,max_uses,expires_at) values($1,$2,$3,$4)',[String(b.code).trim().toUpperCase(),Math.min(100,+b.percent||0),+b.max_uses||0,b.expires_at||null]);res.json({ok:true})});
app.put('/admin/plans/:tier',admin,async(req,res)=>{const b=req.body;await q('update plans set price_cents=$1,days=$2,perks=$3 where tier=$4',[cents(b.price),+b.days||30,b.perks||'',req.params.tier]);res.json({ok:true})});
app.post('/admin/tickets/:id/reply',admin,async(req,res)=>{await q("update tickets set reply=$1,status='answered' where id=$2",[req.body.reply,req.params.id]);res.json({ok:true})});
/* Account recovery: after a factory reset or a new phone, the new phone registers as a new member.
   This moves that phone onto the member's old account and removes the empty new record. */
app.post('/admin/users/:id/transfer',admin,async(req,res)=>{
  const to=+req.params.id,from=+req.body.from;
  if(!Number.isInteger(to)||!Number.isInteger(from)||to<1||from<1||to===from)return res.status(400).json({error:'Enter the member number of the new phone'});
  const c=await pool.connect();
  try{
    await c.query('begin');
    const error=await movePhone(c,to,from);
    if(error){await c.query('rollback');return res.status(400).json({error})}
    await c.query('commit');res.json({ok:true});
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
});
app.patch('/admin/users/:id',admin,async(req,res)=>{
  const b=req.body,id=req.params.id;
  if(RANK[b.tier])await q('update users set tier=$1 where id=$2',[b.tier,id]);
  if(b.add_days)await q("update users set expires_at=greatest(now(),expires_at)+make_interval(days=>$1) where id=$2",[+b.add_days,id]);
  if(b.expires_at)await q('update users set expires_at=$1 where id=$2',[b.expires_at,id]);
  if(b.toggle_ban)await q('update users set banned=not banned where id=$1',[id]);
  if(b.label!==undefined)await q('update users set label=$1 where id=$2',[String(b.label).slice(0,80),id]);
  if(b.reset_device)await q('update users set device_hash=null where id=$1',[id]);
  res.json({ok:true});
});

app.use((e,req,res,n)=>{console.error(e);if(res.headersSent)return;res.status(e.status===400?400:500).json({error:e.userMessage||'Something went wrong. Try again'})});
pool.query(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8')).then(()=>app.listen(E.PORT||3000,()=>{console.log('Monarch API running');require('./lib/health').startMonitor(q,+E.HEALTH_INTERVAL_MS||60000)})).catch(e=>{console.error(e);process.exit(1)});
