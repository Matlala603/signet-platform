require('express-async-errors');
const express=require('express'),cors=require('cors'),jwt=require('jsonwebtoken'),crypto=require('crypto'),fs=require('fs'),path=require('path'),multer=require('multer'),rateLimit=require('express-rate-limit'),{Pool}=require('pg');
const E=process.env,RANK={standard:1,premium:2,diamond:3};
const pool=new Pool({connectionString:E.DATABASE_URL,ssl:{rejectUnauthorized:false}});
const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const UP=E.UPLOAD_DIR||path.join(__dirname,'uploads');fs.mkdirSync(UP,{recursive:true});
const app=express();app.set('trust proxy',1);app.use(cors());app.use(express.json());app.use(express.urlencoded({extended:true}));
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const rank=u=>new Date(u.expires_at)>new Date()?RANK[u.tier]||0:0;
const pub=u=>({id:u.id,email:u.email,tier:u.tier,expires_at:u.expires_at,active:rank(u)>0});
const auth=async(req,res,next)=>{try{const t=(req.headers.authorization||'').slice(7);const{id,dh}=jwt.verify(t,E.JWT_SECRET);const[u]=await q('select * from users where id=$1',[id]);if(!u||u.banned||u.device_hash!==dh)return res.status(401).json({error:'Session ended. Sign in again'});req.user=u;next()}catch{res.status(401).json({error:'Sign in required'})}};
const admin=(req,res,next)=>E.ADMIN_KEY&&req.headers['x-admin-key']===E.ADMIN_KEY?next():res.status(401).json({error:'Forbidden'});

/* ---------- auth: email OTP + hardware lock ---------- */
/* shared by email code and Google sign-in: hardware lock, one account per device, 3-day trial */
async function enroll(email,device){
  const dh=sha(E.DEVICE_SALT+[device.id,device.manufacturer,device.model].join('|'));
  let[u]=await q('select * from users where email=$1',[email]);
  if(u){
    if(u.banned)return{status:403,error:'This account is suspended'};
    if(u.device_hash&&u.device_hash!==dh)return{status:403,error:'This account is locked to another device. Contact support to move it'};
    if(!u.device_hash){const[x]=await q('select 1 from users where device_hash=$1',[dh]);if(x)return{status:403,error:'This device already has a Monarch account'};await q('update users set device_hash=$1 where id=$2',[dh,u.id]);u.device_hash=dh}
  }else{
    const[x]=await q('select 1 from users where device_hash=$1',[dh]);
    if(x)return{status:403,error:'This device already has a Monarch account'};
    [u]=await q("insert into users(email,device_hash,tier,expires_at) values($1,$2,'standard',now()+interval '3 days') returning *",[email,dh]);
  }
  return{u,dh};
}
const lim=rateLimit({windowMs:600000,max:10});
const norm=e=>String(e||'').trim().toLowerCase();
app.post('/api/auth/request',lim,async(req,res)=>{
  const email=norm(req.body.email);if(!/^\S+@\S+\.\S+$/.test(email))return res.status(400).json({error:'Enter a valid email address'});
  const code=String(crypto.randomInt(100000,999999));
  await q("insert into otps values($1,$2,now()+interval '10 minutes',0) on conflict(email) do update set code=$2,expires_at=excluded.expires_at,attempts=0",[email,sha(code)]);
  if(!E.RESEND_API_KEY){console.log(`[SETUP MODE] Sign-in code for ${email}: ${code}`);return res.json({ok:true})}
  const mr=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+E.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:E.MAIL_FROM,to:[email],subject:'Your Monarch code',text:`Your Monarch verification code is ${code}. It expires in 10 minutes.`,html:`<div style="font-family:Georgia,serif;max-width:420px;margin:auto;padding:24px;color:#0a0a0a"><h2 style="margin:0 0 12px">Monarch</h2><p>Your verification code</p><p style="font-size:34px;letter-spacing:6px;margin:8px 0"><b>${code}</b></p><p style="color:#707070">It expires in 10 minutes. If you did not ask for it, ignore this email.</p></div>`})});
  if(!mr.ok){console.error('Resend',mr.status,await mr.text());return res.status(502).json({error:'Could not send the code. Try again shortly'})}
  res.json({ok:true});
});
app.post('/api/auth/verify',lim,async(req,res)=>{
  const email=norm(req.body.email),{code,device}=req.body;
  if(!device||!device.id)return res.status(400).json({error:'Device could not be verified'});
  const[o]=await q('select * from otps where email=$1',[email]);
  if(!o||new Date(o.expires_at)<new Date()||o.attempts>=5)return res.status(400).json({error:'Code expired. Request a new one'});
  if(o.code!==sha(String(code).trim())){await q('update otps set attempts=attempts+1 where email=$1',[email]);return res.status(400).json({error:'Incorrect code'})}
  await q('delete from otps where email=$1',[email]);
  const r=await enroll(email,device);if(r.error)return res.status(r.status).json({error:r.error});
  const{u,dh}=r;
  res.json({token:jwt.sign({id:u.id,dh},E.JWT_SECRET,{expiresIn:'90d'}),user:pub(u)});
});
app.get('/api/me',auth,(req,res)=>res.json(pub(req.user)));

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
  let t;try{t=jwt.verify(req.params.t,E.JWT_SECRET)}catch{return res.status(401).send('This link has expired. Go back to Monarch and tap Download again.')}
  if(active>=(CAP[t.r]||5))return res.status(503).send('Servers are busy right now. Premium and Diamond members skip the queue.');
  const[f]=await q('select * from files where id=$1',[t.f]);if(!f)return res.sendStatus(404);
  active++;res.on('close',()=>{active--});
  res.download(path.join(UP,f.path),f.title.replace(/[^\w.-]+/g,'_')+path.extname(f.path));
});

/* ---------- support ---------- */
app.get('/api/tickets',auth,async(req,res)=>res.json(await q('select id,subject,message,reply,status,created_at from tickets where user_id=$1 order by id desc',[req.user.id])));
app.post('/api/tickets',auth,async(req,res)=>{const{subject,message}=req.body;if(!subject||!message)return res.status(400).json({error:'Add a subject and message'});await q('insert into tickets(user_id,subject,message) values($1,$2,$3)',[req.user.id,String(subject).slice(0,120),String(message).slice(0,2000)]);res.json({ok:true})});

/* ---------- payments (PayFast) ---------- */
const PF=()=>E.PAYFAST_SANDBOX==='1'?'https://sandbox.payfast.co.za/eng/process':'https://www.payfast.co.za/eng/process';
const enc=s=>encodeURIComponent(String(s).trim()).replace(/%20/g,'+').replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const sign=pairs=>{let s=pairs.map(([k,v])=>`${k}=${enc(v)}`).join('&');if(E.PAYFAST_PASSPHRASE)s+='&passphrase='+enc(E.PAYFAST_PASSPHRASE);return crypto.createHash('md5').update(s).digest('hex')};
async function fulfil(id){
  const[p]=await q("update payments set status='complete' where id=$1 and status='pending' returning *",[id]);if(!p)return;
  if(p.coupon)await q('update coupons set used=used+1 where code=$1',[p.coupon]);
  if(p.kind==='file')await q('insert into purchases values($1,$2) on conflict do nothing',[p.user_id,p.ref]);
  else{const[pl]=await q('select days from plans where tier=$1',[p.ref]);await q("update users set tier=$2,expires_at=greatest(now(),expires_at)+make_interval(days=>$3) where id=$1",[p.user_id,p.ref,pl.days])}
}
app.post('/api/pay',auth,async(req,res)=>{
  const{kind,ref,coupon}=req.body;let amt;
  if(kind==='plan'){const[p]=await q('select * from plans where tier=$1',[ref]);if(!p)return res.status(400).json({error:'Unknown plan'});amt=p.price_cents}
  else if(kind==='file'){const[f]=await q('select * from files where id=$1 and price_cents>0',[ref]);if(!f)return res.status(400).json({error:'This file is not for sale'});amt=f.price_cents}
  else return res.status(400).json({error:'Bad request'});
  let cp=null;
  if(coupon&&String(coupon).trim()){[cp]=await q("select * from coupons where code=$1 and active and (expires_at is null or expires_at>now()) and (max_uses=0 or used<max_uses)",[String(coupon).trim().toUpperCase()]);if(!cp)return res.status(400).json({error:'This coupon is invalid or expired'});amt=Math.round(amt*(100-cp.percent)/100)}
  const token=crypto.randomBytes(16).toString('hex');
  const[p]=await q('insert into payments(user_id,kind,ref,amount_cents,coupon,token) values($1,$2,$3,$4,$5,$6) returning id',[req.user.id,kind,String(ref),amt,cp?cp.code:null,token]);
  if(amt<=0){await fulfil(p.id);return res.json({done:true})}
  res.json({url:`${E.PUBLIC_URL}/pay/go/${token}`,amount:amt});
});
app.get('/pay/go/:t',async(req,res)=>{
  const[p]=await q("select p.*,u.email from payments p join users u on u.id=p.user_id where token=$1 and status='pending'",[req.params.t]);if(!p)return res.status(404).send('Payment link not found');
  const pairs=[['merchant_id',E.PAYFAST_MERCHANT_ID],['merchant_key',E.PAYFAST_MERCHANT_KEY],['return_url',E.PUBLIC_URL+'/pay/done'],['cancel_url',E.PUBLIC_URL+'/pay/cancel'],['notify_url',E.PUBLIC_URL+'/api/pay/itn'],['email_address',p.email],['m_payment_id',p.id],['amount',(p.amount_cents/100).toFixed(2)],['item_name',p.kind==='plan'?`Monarch ${p.ref} membership`:`Monarch file ${p.ref}`]];
  pairs.push(['signature',sign(pairs)]);
  res.send(`<!doctype html><body onload="document.f.submit()" style="font-family:sans-serif"><form name=f method=post action="${PF()}">${pairs.map(([k,v])=>`<input type=hidden name="${k}" value="${String(v).replace(/"/g,'&quot;')}">`).join('')}</form><p>Opening secure payment...</p></body>`);
});
const page=m=>(req,res)=>res.send(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;text-align:center;padding:30vh 24px"><h2>${m}</h2><p>You can return to Monarch now.</p>`);
app.get('/pay/done',page('Payment received'));app.get('/pay/cancel',page('Payment cancelled'));
app.post('/api/pay/itn',async(req,res)=>{
  res.sendStatus(200);
  try{const b=req.body,pairs=Object.entries(b).filter(([k])=>k!=='signature');
    if(sign(pairs)!==b.signature||b.payment_status!=='COMPLETE')return;
    const[p]=await q("select * from payments where id=$1 and status='pending'",[b.m_payment_id]);
    if(!p||(p.amount_cents/100).toFixed(2)!==Number(b.amount_gross).toFixed(2))return;
    await fulfil(p.id);
  }catch(e){console.error('ITN',e)}
});

require('./vpn')({app,q,auth,admin,rank,RANK});
require('./google')({app,q,enroll,jwt,E,pub,rateLimit});
/* ---------- admin ---------- */
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'admin.html')));
const up=multer({storage:multer.diskStorage({destination:UP,filename:(r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname))}),limits:{fileSize:(+E.MAX_UPLOAD_MB||2048)*1048576}});
const T={servers:'id',networks:'id',files:'id',users:'id',announcements:'id',coupons:'code',tickets:'id',plans:'tier',payments:'id'};
const cents=v=>Math.round(parseFloat(v||0)*100)||0;
app.get('/admin/list/:t',admin,async(req,res)=>{const k=T[req.params.t];if(!k)return res.sendStatus(404);res.json(await q(`select * from ${req.params.t} order by ${k} desc limit 300`))});
app.post('/admin/files',admin,up.single('file'),async(req,res)=>{
  const b=req.body,f=req.file;if(!f||!b.title)return res.status(400).json({error:'Add a title and a file'});
  await q('insert into files(title,description,tier,price_cents,path,size,mime) values($1,$2,$3,$4,$5,$6,$7)',[b.title,b.description||'',RANK[b.tier]?b.tier:'standard',cents(b.price),f.filename,f.size,f.mimetype]);res.json({ok:true});
});
app.patch('/admin/files/:id',admin,async(req,res)=>{const b=req.body;if(RANK[b.tier])await q('update files set tier=$1 where id=$2',[b.tier,req.params.id]);if(b.price!==undefined)await q('update files set price_cents=$1 where id=$2',[cents(b.price),req.params.id]);res.json({ok:true})});
app.delete('/admin/:t/:id',admin,async(req,res)=>{
  if(!['files','announcements','coupons'].includes(req.params.t))return res.sendStatus(404);
  const[r]=await q(`delete from ${req.params.t} where ${T[req.params.t]}=$1 returning *`,[req.params.id]);
  if(r&&r.path)fs.unlink(path.join(UP,r.path),()=>{});res.json({ok:true});
});
app.post('/admin/announcements',admin,async(req,res)=>{await q('insert into announcements(title,body) values($1,$2)',[req.body.title,req.body.body]);res.json({ok:true})});
app.post('/admin/coupons',admin,async(req,res)=>{const b=req.body;await q('insert into coupons(code,percent,max_uses,expires_at) values($1,$2,$3,$4)',[String(b.code).trim().toUpperCase(),Math.min(100,+b.percent||0),+b.max_uses||0,b.expires_at||null]);res.json({ok:true})});
app.put('/admin/plans/:tier',admin,async(req,res)=>{const b=req.body;await q('update plans set price_cents=$1,days=$2,perks=$3 where tier=$4',[cents(b.price),+b.days||30,b.perks||'',req.params.tier]);res.json({ok:true})});
app.post('/admin/tickets/:id/reply',admin,async(req,res)=>{await q("update tickets set reply=$1,status='answered' where id=$2",[req.body.reply,req.params.id]);res.json({ok:true})});
app.patch('/admin/users/:id',admin,async(req,res)=>{
  const b=req.body,id=req.params.id;
  if(RANK[b.tier])await q('update users set tier=$1 where id=$2',[b.tier,id]);
  if(b.add_days)await q("update users set expires_at=greatest(now(),expires_at)+make_interval(days=>$1) where id=$2",[+b.add_days,id]);
  if(b.expires_at)await q('update users set expires_at=$1 where id=$2',[b.expires_at,id]);
  if(b.toggle_ban)await q('update users set banned=not banned where id=$1',[id]);
  if(b.reset_device)await q('update users set device_hash=null where id=$1',[id]);
  res.json({ok:true});
});

app.use((e,req,res,n)=>{console.error(e);if(res.headersSent)return;res.status(500).json({error:'Something went wrong. Try again'})});
pool.query(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8')).then(()=>app.listen(E.PORT||3000,()=>console.log('Monarch API running'))).catch(e=>{console.error(e);process.exit(1)});
