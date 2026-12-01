/* Server catalog, networks, app updates and info. Response shapes follow the SafeKeep backend contract so the native engine can consume them. */
const { seal } = require('./crypto');
const { publicStatus, checkServer } = require('./lib/health');
const { countryCode } = require('./lib/country');
const { provisionNode } = require('./lib/pxxl');
/* New Pxxl servers stay hidden until they have passed a real health check. */
const published = x => x.source !== 'pxxl' || !!x.first_online_at;
/* Public facts only: never the config, credentials or address. The verified exit country wins over the typed one. */
const meta = x => ({ id: x.id, name: x.name, country: x.country, city: x.city, protocol: x.protocol, priority: x.priority, package_id: x.tier, network_id: x.network_id || null,
  country_code: x.exit_country || countryCode(x.country), status: publicStatus(x), checked_at: x.health_checked_at || null });
const isJson=v=>{try{JSON.parse(v);return true}catch{return false}};

/* Validate against the formats the Android XrayConfigFactory can actually import. */
function validateServerConfig(config){
  const raw=String(config||'').trim();
  if(raw.startsWith('{')){
    let obj;try{obj=JSON.parse(raw)}catch{return 'The config is not valid JSON'}
    if(!obj||!Array.isArray(obj.outbounds)||!obj.outbounds.some(o=>o&&typeof o.protocol==='string'&&o.protocol&&o.settings&&typeof o.settings==='object'))
      return 'Xray JSON must contain at least one configured outbound';
    return '';
  }
  const scheme=raw.slice(0,raw.indexOf('://')).toLowerCase();
  if(!['vless','vmess','trojan','ss','socks','socks5'].includes(scheme))return 'Use a supported VLESS, VMess, Trojan, Shadowsocks or SOCKS5 link, or valid Xray JSON';
  if(scheme==='socks'||scheme==='socks5'){
    const m=raw.split('#')[0].match(/^socks5?:\/\/(?:([^@\/]*)@)?(\[[0-9a-fA-F:]+\]|[^:\/?@\s]+):(\d{1,5})\/?$/i);
    if(!m||+m[3]<1||+m[3]>65535)return 'SOCKS5 link must look like socks5://user:password@host:port';
    if(m[1]!==undefined&&!/^[^:]+:.+$/.test(m[1]))return 'SOCKS5 sign-in must be written as user:password';
    return '';
  }
  if(scheme==='vmess'){
    try{
      const encoded=raw.slice('vmess://'.length).split('#')[0].trim();
      if(!encoded)return 'VMess link is empty';
      const data=JSON.parse(Buffer.from(encoded,'base64').toString('utf8'));
      const port=Number(data.port||443);
      if(!String(data.add||'').trim()||!String(data.id||'').trim()||!Number.isInteger(port)||port<1||port>65535)return 'VMess link must include a host, user ID and valid port';
      const net=String(data.net||'tcp').toLowerCase();
      if(!['tcp','ws','grpc'].includes(net))return 'This VMess transport must be supplied as full Xray JSON';
      return '';
    }catch{return 'VMess link could not be decoded. Check its Base64 JSON';}
  }
  if(scheme==='ss'){
    try{
      const body=raw.slice('ss://'.length).split('#')[0];
      let credentials='',hostPort='';
      if(body.includes('@')){
        const at=body.lastIndexOf('@');credentials=body.slice(0,at);hostPort=body.slice(at+1);
        if(!credentials.includes(':'))credentials=Buffer.from(credentials,'base64').toString('utf8');
      }else{
        const decoded=Buffer.from(body,'base64').toString('utf8');
        const at=decoded.lastIndexOf('@');if(at<0)return 'Shadowsocks link has no host';
        credentials=decoded.slice(0,at);hostPort=decoded.slice(at+1);
      }
      const colon=credentials.indexOf(':');const split=hostPort.lastIndexOf(':');
      const port=Number(hostPort.slice(split+1));
      if(colon<1||!credentials.slice(colon+1)||split<1||!hostPort.slice(0,split)||!Number.isInteger(port)||port<1||port>65535)
        return 'Shadowsocks link must include a method, password, host and valid port';
      return '';
    }catch{return 'Shadowsocks link could not be decoded';}
  }
  try{
    const u=new URL(raw);
    const user=decodeURIComponent(scheme==='vless'?u.username:u.username);
    const host=u.hostname;
    const port=u.port?Number(u.port):443;
    if(!host||!user||!Number.isInteger(port)||port<1||port>65535)return scheme==='vless'?'VLESS link must include a user ID, host and valid port':'Trojan link must include a password, host and valid port';
    const net=(u.searchParams.get('type')||'tcp').toLowerCase();
    if(!['tcp','ws','grpc'].includes(net))return 'This '+scheme.toUpperCase()+' transport must be supplied as full Xray JSON';
    const security=(u.searchParams.get('security')||(scheme==='trojan'?'tls':'none')).toLowerCase();
    if(!['none','tls'].includes(security))return 'This security mode must be supplied as full Xray JSON';
    return '';
  }catch{return scheme.toUpperCase()+' link could not be parsed';}
}
/* Lets the admin set SNI / Host once in the form instead of hand-editing every link.
   Only standard Xray fields (tlsSettings.serverName, wsSettings.headers.Host, or a link's
   own sni=/host= query params) are touched -- no cloaking or injection behavior is added. */
function applyOverrides(config,sni,host){
  sni=String(sni||'').trim();host=String(host||'').trim();
  if(!sni&&!host)return config;
  const raw=String(config).trim();
  if(raw.startsWith('{')){
    let obj;try{obj=JSON.parse(raw)}catch{return config}
    for(const ob of obj.outbounds||[]){
      const ss=ob.streamSettings;if(!ss)continue;
      if(sni&&ss.tlsSettings)ss.tlsSettings.serverName=sni;
      if(host&&ss.network==='ws'){ss.wsSettings=ss.wsSettings||{};ss.wsSettings.headers=ss.wsSettings.headers||{};ss.wsSettings.headers.Host=host}
    }
    return JSON.stringify(obj);
  }
  if(/^vmess:\/\//i.test(raw)){
    // VMess links are Base64 JSON, not URLs: edit the JSON fields.
    try{
      const[body,...frag]=raw.slice('vmess://'.length).split('#');
      const data=JSON.parse(Buffer.from(body,'base64').toString('utf8'));
      if(sni)data.sni=sni;
      if(host)data.host=host;
      return 'vmess://'+Buffer.from(JSON.stringify(data),'utf8').toString('base64')+(frag.length?'#'+frag.join('#'):'');
    }catch{return config}
  }
  if(/^(vless|trojan):\/\//i.test(raw)){
    try{
      const u=new URL(raw);
      if(sni)u.searchParams.set('sni',sni);
      if(host)u.searchParams.set('host',host);
      return u.toString();
    }catch{return config}
  }
  return config; // ss:// and anything else: no TLS/host fields to override
}

module.exports=({app,q,auth,admin,rank,RANK})=>{
  const get=async()=>Object.fromEntries((await q('select * from settings')).map(r=>[r.key,r.value]));
  const bump=()=>q("insert into settings values('revision','1') on conflict(key) do update set value=(settings.value::bigint+1)::text");
  const slug=s=>String(s).trim().toLowerCase().replace(/[^a-z0-9_-]+/g,'-');

  app.get('/api/health',(req,res)=>res.json({ok:true,time:new Date()}));
  app.get('/api/info',async(req,res)=>{const s=await get();res.json({about:s.about||'',support_contact:s.support_contact||'',maintenance:s.maintenance||''})});

  /* members: servers the plan allows carry config_json; others are returned locked (only with ?all=1) and never carry config */
  app.get('/api/v1/vpn/servers',auth,async(req,res)=>{
    const s=await get(),r=rank(req.user),all=req.query.all==='1';
    const nets=await q('select * from networks where enabled order by priority,name');
    const rows=await q('select * from servers where enabled order by priority,name');
    const servers=rows.filter(published).map(x=>{const locked=RANK[x.tier]>r,maintenance=!!x.maintenance;return{...meta(x),enabled:true,locked,maintenance,...(locked||maintenance?{}:{blob:seal({v:1,name:x.name,country:x.country,city:x.city,protocol:x.protocol,tier:x.tier,exp:null,note:'',config:x.config}).toString('base64')})}}).filter(x=>all||!x.locked);
    res.set('Cache-Control','no-store');
    res.json({revision:+(s.revision||1),issued_at:new Date().toISOString(),update_mode:s.update_mode==='force'?'force':'prompt',force_update:s.update_mode==='force',note:s.note||'',servers,networks:nets.map(n=>({id:n.id,name:n.name,carrier:n.carrier,icon:n.icon,detail:n.detail,package_id:n.tier,priority:n.priority,enabled:true}))});
  });
  /* Used to bundle the server list into the app and to refresh status before sign-in. */
  app.get('/api/v1/vpn/catalog',async(req,res)=>{
    const s=await get(),rows=await q('select * from servers where enabled order by priority,name');
    res.set('Cache-Control','no-store');
    res.json({revision:+(s.revision||1),issued_at:new Date().toISOString(),servers:rows.filter(published).map(meta)});
  });
  app.get('/api/v1/app/update',async(req,res)=>{const s=await get();res.json({version_code:+s.version_code||0,version_name:s.version_name||'',required:s.required==='true',apk_url:s.apk_url||'',sha256:s.sha256||'',release_notes:s.release_notes||'',size_bytes:+s.size_bytes||0})});

  /* admin */
  const KEYS=['update_mode','note','about','support_contact','maintenance','version_code','version_name','required','apk_url','sha256','release_notes','size_bytes'];
  app.get('/admin/settings',admin,async(req,res)=>res.json(await get()));
  app.put('/admin/settings',admin,async(req,res)=>{for(const k of KEYS)if(req.body[k]!==undefined)await q('insert into settings values($1,$2) on conflict(key) do update set value=$2',[k,String(req.body[k])]);await bump();res.json({ok:true})});
  app.post('/admin/servers',admin,async(req,res)=>{
    const b=req.body;let cfg=String(b.config||'').trim();
    if(!b.id||!b.name||!cfg)return res.status(400).json({error:'Add an id, a name and the server config'});
    if(String(b.id).length>80||String(b.name).length>100||cfg.length>200000)return res.status(400).json({error:'Server id, name or configuration is too large'});
    const configError=validateServerConfig(cfg);
    if(configError)return res.status(400).json({error:configError});
    cfg=applyOverrides(cfg,b.sni,b.host);
    await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config,maintenance) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      on conflict(id) do update set name=$2,country=$3,city=$4,protocol=$5,tier=$6,priority=$7,network_id=$8,enabled=$9,config=$10,maintenance=$11,health_status=case when servers.config=$10 then servers.health_status else 'unknown' end,health_checked_at=case when servers.config=$10 then servers.health_checked_at end,exit_country=case when servers.config=$10 then servers.exit_country else '' end`,
      [slug(b.id),b.name,b.country||'',b.city||'',b.protocol||'standard',RANK[b.tier]?b.tier:'standard',+b.priority||100,b.network_id?slug(b.network_id):null,b.enabled!=='false',cfg,b.maintenance==='true']);
    await bump();res.json({ok:true});
  });
  const creating=new Set();
  app.post('/admin/pxxl/nodes',admin,async(req,res)=>{
    const b=req.body,id=slug(b.id||''),name=String(b.name||'').trim();
    if(!id||id.length>30||!name||name.length>100)return res.status(400).json({error:'Add a short id (up to 30 characters) and a name'});
    if(creating.has(id)||(await q('select 1 from servers where id=$1',[id])).length)return res.status(409).json({error:'A server with this id already exists'});
    creating.add(id);
    try{
      const out=await provisionNode(process.env,{id,name},{onProject:async o=>{
        await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config,source,pxxl_project_id) values($1,$2,$3,$4,'vless',$5,$6,null,true,$7,'pxxl',$8)`,
          [id,name,String(b.country||'Germany').slice(0,40),String(b.city||'').slice(0,40),RANK[b.tier]?b.tier:'standard',+b.priority||100,o.config,o.projectId]);
        await bump();
      }});
      res.json({ok:true,projectId:out.projectId,next:'In the Pxxl dashboard, turn on WebSocket Support for '+out.host+'. The server appears in the app after it passes a health check.'});
    }catch(e){console.error('Pxxl provisioning:',e.message);res.status(502).json({error:e.message+'. If a project was created, delete this server here and the project in Pxxl before retrying'})}
    finally{creating.delete(id)}
  });
  app.post('/admin/servers/:id/check',admin,async(req,res)=>{
    const[x]=await q('select id,config from servers where id=$1',[req.params.id]);if(!x)return res.status(404).json({error:'Server not found'});
    const r=await checkServer(q,x);await bump();res.json(r);
  });
  app.post('/admin/servers/:id/toggle',admin,async(req,res)=>{await q('update servers set enabled=not enabled where id=$1',[req.params.id]);await bump();res.json({ok:true})});
  app.delete('/admin/servers/:id',admin,async(req,res)=>{await q('delete from servers where id=$1',[req.params.id]);await bump();res.json({ok:true})});
  app.post('/admin/networks',admin,async(req,res)=>{
    const b=req.body;if(!b.id||!b.name)return res.status(400).json({error:'Add an id and a name'});
    await q(`insert into networks(id,name,carrier,icon,detail,tier,priority,enabled) values($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict(id) do update set name=$2,carrier=$3,icon=$4,detail=$5,tier=$6,priority=$7,enabled=$8`,
      [slug(b.id),b.name,b.carrier||'',b.icon||'globe',b.detail||'',RANK[b.tier]?b.tier:'standard',+b.priority||100,b.enabled!=='false']);
    await bump();res.json({ok:true});
  });
  app.delete('/admin/networks/:id',admin,async(req,res)=>{await q('delete from networks where id=$1',[req.params.id]);await bump();res.json({ok:true})});

  /* encrypted config files made in the admin panel */
  const file=(res,name,obj)=>{res.setHeader('Content-Type','application/octet-stream');res.setHeader('Content-Disposition',`attachment; filename="${slug(name)||'config'}.monarch"`);res.send(seal(obj))};
  app.get('/admin/servers/:id/export',admin,async(req,res)=>{
    const[x]=await q('select * from servers where id=$1',[req.params.id]);if(!x)return res.status(404).json({error:'Server not found'});
    file(res,x.name,{v:1,name:x.name,country:x.country,city:x.city,protocol:x.protocol,tier:x.tier,exp:null,note:'',config:x.config});
  });
  app.post('/admin/configfile',admin,async(req,res)=>{
    const b=req.body;let cfg=String(b.config||'').trim();
    if(!b.name||!cfg)return res.status(400).json({error:'Add a name and the server config'});
    const configError=validateServerConfig(cfg);
    if(configError)return res.status(400).json({error:configError});
    cfg=applyOverrides(cfg,b.sni,b.host);
    const exp=b.exp?new Date(b.exp+'T23:59:59.000Z').toISOString():null;
    file(res,b.name,{v:1,name:String(b.name).slice(0,60),country:String(b.country||'').slice(0,40),city:String(b.city||'').slice(0,40),protocol:String(b.protocol||'standard'),tier:RANK[b.tier]?b.tier:'standard',exp,note:String(b.note||'').slice(0,200),config:cfg});
  });
};

module.exports.validateServerConfig=validateServerConfig;
module.exports.applyOverrides=applyOverrides;
