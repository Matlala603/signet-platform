/* Google sign-in through the system browser. The app starts a flow, opens Google, then polls until the callback has finished. */
const crypto=require('crypto');
module.exports=({app,q,enroll,jwt,E,pub,rateLimit})=>{
  const redirect=()=>E.PUBLIC_URL+'/api/auth/google/callback';
  const initLim=rateLimit({windowMs:600000,max:15}),claimLim=rateLimit({windowMs:600000,max:300});
  const page=(res,m,ok)=>res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#000;color:#fff;font-family:Georgia,serif;text-align:center;padding:28vh 24px"><h2 style="font-weight:500">${String(m).replace(/[<>&]/g,'')}</h2><p style="font-family:sans-serif;color:#999">${ok?'Taking you back to Monarch...':'Return to Monarch and try again.'}</p><p><a href="monarch://done" style="display:inline-block;margin-top:18px;padding:13px 28px;border-radius:99px;background:#fff;color:#000;text-decoration:none;font-family:sans-serif">Return to Monarch</a></p>${ok?'<script>setTimeout(function(){location.href="monarch://done"},400)</script>':''}`);
  const fail=async(state,m)=>q('update google_states set error=$2 where state=$1',[state,m]);

  app.post('/api/auth/google/init',initLim,async(req,res)=>{
    const d=req.body.device;if(!d||!d.id)return res.status(400).json({error:'Device could not be verified'});
    if(!E.GOOGLE_CLIENT_ID)return res.status(503).json({error:'Google sign-in is not set up yet'});
    const state=crypto.randomBytes(24).toString('hex');
    await q("insert into google_states(state,device,expires_at) values($1,$2,now()+interval '10 minutes')",[state,JSON.stringify(d)]);
    const url='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:E.GOOGLE_CLIENT_ID,redirect_uri:redirect(),response_type:'code',scope:'openid email',state,prompt:'select_account'});
    res.json({url,state});
  });
  app.get('/api/auth/google/callback',async(req,res)=>{
    const{code,state,error}=req.query;
    const[st]=await q('select * from google_states where state=$1 and expires_at>now() and token is null and error is null',[String(state||'')]);
    if(!st)return page(res,'This sign-in link has expired');
    if(error||!code){await fail(st.state,'Google sign-in was cancelled');return page(res,'Sign-in cancelled')}
    const tr=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:String(code),client_id:E.GOOGLE_CLIENT_ID,client_secret:E.GOOGLE_CLIENT_SECRET,redirect_uri:redirect(),grant_type:'authorization_code'})});
    const tj=await tr.json().catch(()=>({}));
    if(!tr.ok||!tj.id_token){await fail(st.state,'Google sign-in failed. Try again');return page(res,'Sign-in failed')}
    let c;try{c=JSON.parse(Buffer.from(tj.id_token.split('.')[1],'base64url').toString())}catch{c={}}
    if(c.aud!==E.GOOGLE_CLIENT_ID||!c.email||c.email_verified!==true){await fail(st.state,'Your Google email could not be verified');return page(res,'Email not verified')}
    const r=await enroll(String(c.email).toLowerCase(),st.device);
    if(r.error){await fail(st.state,r.error);return page(res,r.error)}
    const token=jwt.sign({id:r.u.id,dh:r.dh},E.JWT_SECRET,{expiresIn:'90d'});
    await q('update google_states set token=$2,user_json=$3 where state=$1',[st.state,token,JSON.stringify(pub(r.u))]);
    page(res,'Signed in',true);
  });
  app.post('/api/auth/google/claim',claimLim,async(req,res)=>{
    const[st]=await q('select * from google_states where state=$1 and expires_at>now()',[String(req.body.state||'')]);
    if(!st)return res.status(404).json({error:'Sign-in expired. Try again'});
    if(st.error){await q('delete from google_states where state=$1',[st.state]);return res.status(403).json({error:st.error})}
    if(!st.token)return res.json({pending:true});
    await q('delete from google_states where state=$1',[st.state]);
    res.json({token:st.token,user:JSON.parse(st.user_json)});
  });
};
