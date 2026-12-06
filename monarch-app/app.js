(function(){
const CROWN='data:image/png;base64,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';
const CROWN_URL=(()=>{try{const b=atob(CROWN.split(',')[1]),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return URL.createObjectURL(new Blob([u],{type:'image/png'}))}catch{return CROWN}})();
const logo=w=>`<img class="logo" src="${CROWN_URL}" style="width:${w}px;height:auto" alt="">`;
const PL=n=>window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins[n];
const Tunnel=window.MonarchTunnel, Catalog=window.MonarchCatalog;
const API=(window.MONARCH_API||'').replace(/\/$/,''),VER=window.MONARCH_VERSION||{code:1,name:'1.0.0'};
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cap=s=>String(s||'').charAt(0).toUpperCase()+String(s||'').slice(1);
const I={
home:'<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
library:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
market:'<path d="M6 7h12l1 13H5z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
heart:'<path d="M12 21s-8-5.5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 10c0 5.5-8 11-8 11z"/>',
flame:'<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/>',
star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
download:'<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 21h16"/>',
lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
crown:'<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>',
support:'<path d="M4 5h16v11H9l-5 4z"/>',
logout:'<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
gear:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
back:'<path d="M15 5l-7 7 7 7"/>',chev:'<path d="M9 5l7 7-7 7"/>',check:'<path d="M5 12l5 5 9-10"/>',
pulse:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
refresh:'<path d="M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4M20 20v-4h-4"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
signal:'<path d="M5 19v-3M10 19v-7M15 19V9M20 19V4"/>',bolt:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
google:'<path d="M20 12h-8M20 12a8 8 0 1 1-2.3-5.7"/>',
chart:'<path d="M4 20V4M4 20h16M8 16v-5M13 16V8M18 16v-9"/>',trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'};
const ic=(n,s=20)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I[n]||I.globe}</svg>`;
const money=c=>'R'+(c/100).toFixed(2);
const size=b=>b>1e9?(b/1e9).toFixed(1)+' GB':b>1e6?(b/1e6).toFixed(1)+' MB':Math.max(1,Math.round(b/1e3))+' KB';
const store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const P=Object.assign({reconnect:true,updates:true,alerts:true,optimizer:true,network:null,server:null},store.get('mp',{}));
const savePrefs=()=>store.set('mp',P);
const log=m=>store.set('ml',[{t:Date.now(),m},...store.get('ml',[])].slice(0,100));
const S={vpn:{state:'idle',message:'',uptimeMs:0,label:''},loadErr:null,token:'',tab:'home',sub:null,me:null,files:[],news:[],plans:[],tickets:[],srv:{servers:[],networks:[],note:'',revision:0},info:{},filter:'all',step:'email',email:'',diag:null,upd:null};
const saveCache=()=>store.set('mc',{me:S.me,files:S.files,news:S.news,plans:S.plans,tickets:S.tickets,info:S.info,srv:S.srv});
const isActive=()=>!!(S.me&&new Date(S.me.expires_at)>new Date());
S.imports=store.get('mi',[]);
S.custom=store.get('mc2',[]);
S.setupMode='direct';
S.setupProto='vless';
S.setupEngine='xray';
S.country='';S.protocol='';S.query='';S.preview=false;S.setupDraft={};S.capabilities=null;S.probing=false;
S.srv.servers=Catalog.merge(window.MONARCH_SERVERS||[],[],false);
const RK={standard:1,premium:2,diamond:3};
const canTier=t=>isActive()&&(RK[S.me.tier]||0)>=(RK[t||'standard']||1);
const expired=i=>!!(i.exp&&new Date(i.exp)<new Date());
const curSv=()=>S.srv.servers.find(s=>s.id===P.server)||S.imports.find(i=>i.id===P.server)||S.custom.find(i=>i.id===P.server)||null;
const fmtB=b=>{b=b||0;return b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':b<1073741824?(b/1048576).toFixed(1)+' MB':(b/1073741824).toFixed(2)+' GB'};
const fmtR=bps=>{const k=(bps||0)/1024;return k<1000?k.toFixed(1)+' KB/s':(k/1024).toFixed(2)+' MB/s'};
const dayKey=(d=new Date())=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
let usage=store.get('mu',{}),usageDirty=0;
const NET={t:0,rx:0,tx:0,down:0,up:0,downs:[],ups:[]};
function flushUsage(){usageDirty=0;const k=Object.keys(usage).sort();while(k.length>60)delete usage[k.shift()];store.set('mu',usage)}
function addUsage(dr,dx){const k=dayKey(),u=usage[k]||(usage[k]=[0,0]);u[0]+=dr;u[1]+=dx;if(++usageDirty>=10)flushUsage()}
function netTick(st){
  if(st.state!=='connected'){if(NET.t){flushUsage();NET.t=0;NET.down=0;NET.up=0;NET.downs=[];NET.ups=[]}return}
  const now=Date.now();
  if(NET.t){const dt=Math.max(.5,(now-NET.t)/1000),dr=Math.max(0,(st.rx||0)-NET.rx),dx=Math.max(0,(st.tx||0)-NET.tx);NET.down=dr/dt;NET.up=dx/dt;NET.downs.push(NET.down);NET.ups.push(NET.up);if(NET.downs.length>60){NET.downs.shift();NET.ups.shift()}addUsage(dr,dx)}
  NET.t=now;NET.rx=st.rx||0;NET.tx=st.tx||0}
const offB=()=>!S.offline?'':`<div class="banner">${String(S.offline).startsWith('Cannot reach')?'You are offline. Your saved servers still work.':'Could not refresh: '+esc(S.offline)+'. Showing saved data.'}</div>`;
let toastT;const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),3200)};

async function api(p,o={}){
  if(S.preview)throw new Error('Account services are available in your configured Android app');
  if(!/^https?:\/\//.test(API))throw new Error('This build is missing its server address');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
    const r=await fetch(API+p,{method:o.method||'GET',signal:controller.signal,headers:{'Content-Type':'application/json',...(S.token?{Authorization:'Bearer '+S.token}:{})},body:o.body?JSON.stringify(o.body):undefined});
    const j=await r.json().catch(()=>null);
    if(!j||typeof j!=='object')throw new Error('The server gave an unexpected reply. Try again');
    if(r.status===401&&S.token&&!p.includes('/auth/'))out(true);
    if(!r.ok)throw new Error(j.error||'Request failed');return j;
  }catch(e){if(e.name==='AbortError')throw new Error('Monarch timed out. Saved profiles are still available');if(e instanceof TypeError)throw new Error('Cannot reach Monarch. Check your connection');throw e}
  finally{clearTimeout(timer)}
}

/* Token storage: prefer the native Keystore-backed store (secureSet/secureGet), which keeps the
   JWT unreadable outside this exact app on this exact device. Falls back to localStorage when the
   native plugin isn't present (web preview) so nothing breaks there. */
async function tokenSave(t){try{const V=PL('MonarchVpn');if(V){await V.secureSet({key:'mt',value:t});localStorage.removeItem('mt');return}}catch{}localStorage.setItem('mt',t)}
async function tokenLoad(){try{const V=PL('MonarchVpn');if(V){const r=await V.secureGet({key:'mt'});if(r&&r.value)return r.value}}catch{}return localStorage.getItem('mt')||''}
async function tokenClear(){try{const V=PL('MonarchVpn');if(V)await V.secureClear({key:'mt'})}catch{}localStorage.removeItem('mt')}

async function envInfo(){const V=PL('MonarchVpn');try{if(V)return await V.env()}catch{}return{userId:0,cert:'',emulator:false}}
async function device(){
  const D=PL('Device'),env=await envInfo();
  // Prefer Settings.Secure.ANDROID_ID (survives uninstall/reinstall of this app on this device)
  // over the Capacitor Device plugin's own generated UUID (stored in app-private storage, wiped
  // on uninstall -- this was the exact cause of the earlier "forgets the phone on reinstall" bug).
  try{if(D){const[a,b]=await Promise.all([D.getId(),D.getInfo()]);const id=(env.androidId&&env.androidId.length>4)?env.androidId:(a.identifier||a.uuid);return{id,model:b.model,manufacturer:b.manufacturer,osVersion:b.osVersion,platform:b.platform,appVersion:VER.name,cert:env.cert||'',userId:env.userId,emulator:!!env.emulator}}}catch{}
  let id=localStorage.getItem('mdev');if(!id){id=crypto.randomUUID();localStorage.setItem('mdev',id)}return{id,model:'web',manufacturer:'web',osVersion:'',platform:'web',appVersion:VER.name,cert:'',userId:0,emulator:false}}

/* ---------- data ---------- */
async function load(){
  try{const[me,files,news,plans,tickets,info]=await Promise.all([api('/api/me'),api('/api/files'),api('/api/announcements'),api('/api/plans'),api('/api/tickets'),api('/api/info')]);
    if(!me||!me.id||!Array.isArray(files)||!Array.isArray(plans))throw new Error('The server gave an unexpected reply');
    Object.assign(S,{me,files,news:Array.isArray(news)?news:[],plans,tickets:Array.isArray(tickets)?tickets:[],info});S.loadErr=null;S.lastErr=null;S.offline=false;await loadServers(true);saveCache();log('Synced account and library');alerts();render()}
  catch(e){S.lastErr=e.message;if(S.me){S.offline=e.message||true;render()}else{S.loadErr=e.message;toast(e.message);render()}}}
async function loadServers(quiet){
  try{const sv=await api('/api/v1/vpn/servers?all=1');if(!Array.isArray(sv.servers))throw new Error('Server list unavailable');S.srv={networks:[],note:'',revision:0,...sv};S.srvErr=null;saveCache();
    const cur=S.srv.servers.find(s=>s.id===P.server&&!s.locked);
    if(!cur&&P.reconnect&&!S.imports.find(i=>i.id===P.server))autoPick();
    log('Server list revision '+S.srv.revision)}catch(e){S.srvErr=e.message;if(!quiet)toast(e.message)}}
const serverFilters=()=>({network:P.network,country:S.country,protocol:S.protocol});
const pool=()=>Tunnel.rank(S.srv.servers,serverFilters(),P.optimizer);
function autoPick(){const l=pool();P.server=l[0]?l[0].id:null;savePrefs();return l[0]}
async function probeLocations(){
  const B=PL('MonarchVpn');if(!B||!B.probeServers){toast('Device latency checks require the updated Android app');return}
  if(S.probing)return;
  const rows=S.srv.servers.filter(x=>x.configured!==false&&!x.locked&&(x.endpoint_host||x.host)&&+(x.endpoint_port||x.port)>0).slice(0,30);
  if(!rows.length){toast('Add a configured endpoint before testing latency');return}
  S.probing=true;render();
  try{const r=await B.probeServers({servers:rows.map(x=>({id:x.id,host:x.endpoint_host||x.host,port:+(x.endpoint_port||x.port)})),timeoutMs:2500});
    for(const result of r.results||[]){const x=S.srv.servers.find(y=>y.id===result.id);if(x)Object.assign(x,result,{status:result.online?'online':'offline',health_source:'device TCP'})}
    saveCache();toast('TCP reachability measured on this device; Connect verifies tunnel traffic');
  }catch(e){toast(e.message||'Could not measure latency')}finally{S.probing=false;render()}
}
async function saveProfiles(){
  const V=PL('MonarchVpn');
  if(V){try{await V.secureSet({key:'profiles',value:JSON.stringify({custom:S.custom,imports:S.imports})});localStorage.removeItem('mc2');localStorage.removeItem('mi');return}catch{throw new Error('Secure profile storage is unavailable; changes were not saved')}}
  store.set('mc2',S.custom);store.set('mi',S.imports);
}
async function restoreProfiles(){const V=PL('MonarchVpn');if(!V)return;try{const r=await V.secureGet({key:'profiles'});if(r.value){const data=JSON.parse(r.value);S.custom=Array.isArray(data.custom)?data.custom:[];S.imports=Array.isArray(data.imports)?data.imports:[]}else if(S.custom.length||S.imports.length)await saveProfiles()}catch{}}

let alerted=false;
function alerts(){if(alerted||!P.alerts||!S.me)return;const ms=new Date(S.me.expires_at)-Date.now();
  if(ms<=0){toast('Your membership has ended. Choose a plan in Account');alerted=true}
  else if(ms<864e5){toast('Your membership ends in under 24 hours');alerted=true}}
function out(silent){try{const V=PL('MonarchVpn');if(V)V.disconnect()}catch{}
  localStorage.removeItem('mc');tokenClear();S.token='';S.me=null;S.offline=false;alerted=false;S.loadErr=null;if(silent){render();register()}else render()}
const row=(icon,t,sub,right,attr='')=>`<div class="rw ${attr?'link':''}" ${attr}><span class="ri">${ic(icon,20)}</span><div class="rt"><b>${t}</b><span class="mut sm">${sub||''}</span></div>${right||''}</div>`;
const tgl=k=>`<button class="tgl ${P[k]?'on':''}" data-a="tg" data-k="${k}" aria-label="Toggle"><i></i></button>`;
const nav=(icon,t,sub,s)=>row(icon,t,sub,ic('chev',18),`data-a="sub" data-s="${s}"`);
const subTop=(t,back='')=>`<div class="top"><button class="ib" data-a="sub" data-s="${back}" aria-label="Back">${ic('back',20)}</button><span class="wm">${t}</span></div>`;
const welcome=()=>`<div class="veil"><div class="welcome"><div class="mark">${logo(78)}</div><h2>Welcome to Monarch</h2><p class="free">Your first 3 days are free</p><p class="mut">Step inside and enjoy a full Standard membership, on us. Every library, every lane, every privilege. Taste the luxury, then decide.</p><p class="mut sm">Monarch recognises your phone, its model and Android version, to run your free trial and membership.</p><button class="btn primary" data-a="wel">Enter Monarch</button><p class="foot" style="margin:6px 0 0">Creators: KanAIRY x sir yawti</p></div></div>`;
const top=()=>`<div class="top">${logo(30)}<span class="wm">Monarch</span></div>`;

/* Real bundled SVG flags (not emoji), work fully offline. Simple but structurally correct
   colors/layout for each country. Unknown country strings get a safe neutral globe icon --
   never a guessed/wrong flag. */
const FLAGS={
'united states':'<svg viewBox="0 0 24 16"><rect width="24" height="16" fill="#B22234"/><g fill="#fff">'+[1,3,5,7,9,11,13].map(y=>`<rect y="${y}" width="24" height="1.23" fill="${y%2?'#fff':'#B22234'}"/>`).join('')+'<rect width="10" height="8.6" fill="#3C3B6E"/></g></svg>',
'usa':'@united states',
'united kingdom':'<svg viewBox="0 0 24 16"><rect width="24" height="16" fill="#00247D"/><path d="M0 0L24 16M24 0L0 16" stroke="#fff" stroke-width="3"/><path d="M0 0L24 16M24 0L0 16" stroke="#CF142B" stroke-width="1.4"/><path d="M12 0V16M0 8H24" stroke="#fff" stroke-width="4.6"/><path d="M12 0V16M0 8H24" stroke="#CF142B" stroke-width="2.6"/></svg>',
'uk':'@united kingdom',
'germany':'<svg viewBox="0 0 24 16"><rect width="24" height="5.33" fill="#000"/><rect y="5.33" width="24" height="5.33" fill="#DD0000"/><rect y="10.66" width="24" height="5.34" fill="#FFCE00"/></svg>',
'netherlands':'<svg viewBox="0 0 24 16"><rect width="24" height="5.33" fill="#AE1C28"/><rect y="5.33" width="24" height="5.33" fill="#fff"/><rect y="10.66" width="24" height="5.34" fill="#21468B"/></svg>',
'france':'<svg viewBox="0 0 24 16"><rect width="8" height="16" fill="#0055A4"/><rect x="8" width="8" height="16" fill="#fff"/><rect x="16" width="8" height="16" fill="#EF4135"/></svg>',
'canada':'<svg viewBox="0 0 24 16"><rect width="24" height="16" fill="#fff"/><rect width="6" height="16" fill="#FF0000"/><rect x="18" width="6" height="16" fill="#FF0000"/><path d="M12 3l1.3 2.6 2.7-.5-1.1 2.5 2.1 1.7-2.7.4.1 2.3-2.4-1.3-2.4 1.3.1-2.3-2.7-.4 2.1-1.7-1.1-2.5 2.7.5z" fill="#FF0000"/></svg>',
'singapore':'<svg viewBox="0 0 24 16"><rect width="24" height="8" fill="#ED2939"/><rect y="8" width="24" height="8" fill="#fff"/><circle cx="6" cy="4" r="2.6" fill="#fff"/><circle cx="7.1" cy="4" r="2.2" fill="#ED2939"/></svg>',
'south africa':'<svg viewBox="0 0 24 16"><rect width="24" height="16" fill="#fff"/><rect width="24" height="5.33" fill="#002395"/><rect y="10.66" width="24" height="5.34" fill="#DE3831"/><path d="M0 5.33L10 8L0 10.66Z" fill="#007A4D"/><path d="M0 5.33L10 8L0 10.66Z" fill="none" stroke="#FFB612" stroke-width="1"/></svg>',
};
function flagSvg(country){
  const k=String(country||'').trim().toLowerCase();if(!k)return ic('globe',20);
  let v=FLAGS[k];if(v&&v.startsWith('@'))v=FLAGS[v.slice(1)];
  if(!v)return ic('globe',20);
  return v.replace('<svg ','<svg class="flag" ');
}

const fmtUp=ms=>{const t=Math.floor((ms||0)/1000);return[Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(n=>String(n).padStart(2,'0')).join(':')};
function vpnHero(sv){const v=S.vpn,st=v.state,on=st==='connected',busy=st==='starting';
  const word=on?'Disconnect':busy?'Connecting':'Connect';
  const line=on?'Connected':busy?(v.message||'Connecting'):st==='error'?(v.message||'Connection failed'):'Not connected';
  return `<div class="vpn"><button class="pwr ${on?'on':''} ${busy?'busy':''}" data-a="vpn" aria-label="${word}"><span class="pw">${word}</span><span class="ps">Tap</span></button><p class="vpn-line ${st==='error'?'bad':''}">${esc(line)}</p><p class="mut sm vpn-time">${on?fmtUp(v.uptimeMs):'&nbsp;'}</p><p class="mut sm vpn-speed">${on?'In '+fmtR(NET.down)+'   Out '+fmtR(NET.up):'&nbsp;'}</p><p class="mut sm">${sv?esc(sv.name):'No server selected'}</p><button class="link" data-a="tab" data-t="servers">${sv?'Change server':'Choose a server'}</button><button class="link" data-a="sub" data-s="analytics">${ic('chart',14)} Analytics</button></div>`}
const memCard=(btn=true)=>S.preview?`<div class="card mem"><div class="row"><span class="tag">Browser preview</span><span class="mut sm">Not connected</span></div><p class="mut sm">Device-wide tunneling runs in the installed Android app. Locations require provisioned server endpoints.</p></div>`:`<div class="card mem"><div class="row"><span class="tag">${esc(S.me.tier)}</span><span class="mut sm">${isActive()?'Active':'Expired'}</span></div><div class="timer tm" data-exp="${esc(S.me.expires_at)}"></div><div class="mut sm">Time left on your membership</div>${btn?`<button class="btn primary sm" style="width:auto;margin-top:6px" data-a="sub" data-s="plans">${isActive()?'Upgrade or renew':'Choose a plan'}</button>`:''}</div>`;
function plansBlock(){
  if(!S.plans.length)return `<div class="card"><p class="mut">Plans and prices load when you are online.</p><button class="btn" data-a="retry">Try again</button></div>`;
  const cur=isActive()?S.me.tier:'';
  return `<h2 class="sec">Membership plans</h2><input id="cp" placeholder="Coupon code (optional)" autocapitalize="characters">`+S.plans.map(p=>`<div class="card plan ${p.tier==='diamond'?'dia':''}"><div class="row"><h3>${cap(p.tier)} ${cur===p.tier?'<span class="tag">Current</span>':''}</h3><b>${money(p.price_cents)} <span class="mut sm">for ${p.days} days</span></b></div><ul>${String(p.perks).split('|').filter(Boolean).map(x=>`<li>${ic('check',14)} ${esc(x)}</li>`).join('')}</ul><button class="btn primary" data-a="plan" data-t="${p.tier}">${cur===p.tier?'Renew':'Upgrade'} with PayFast</button></div>`).join('')+`<p class="mut sm" style="text-align:center;padding:4px 10px">Secure payment by PayFast. Pay by card, Instant EFT or Capitec Pay. Your membership updates by itself after payment.</p>`}
function fileCard(f){
  const R=['heart','flame','star'].map(k=>`<button class="react ${f.mine.includes(k)?'on':''}" data-a="react" data-id="${f.id}" data-k="${k}">${ic(k,16)}<span>${f.reacts[k]||0}</span></button>`).join('');
  const cta=f.can?`<button class="btn sm" data-a="dl" data-id="${f.id}">${ic('download',16)} Download</button>`:f.price_cents>0?`<button class="btn sm" data-a="buy" data-id="${f.id}">${ic('market',16)} Buy for ${money(f.price_cents)}</button>`:`<button class="btn sm" data-a="tab" data-t="account">${ic('lock',16)} ${cap(f.tier)} members only</button>`;
  return `<div class="card"><div class="row"><h3>${esc(f.title)}</h3><span class="tag">${esc(f.tier)}</span></div>${f.description?`<p class="mut sm">${esc(f.description)}</p>`:''}<div class="row"><span class="mut sm">${size(f.size)}</span><div class="reacts">${R}</div></div>${cta}</div>`}
const files=l=>l.length?l.map(fileCard).join(''):'<div class="empty">Nothing here yet. New drops appear as soon as they are released.</div>';
/* Real status only: s.online is true/false from an actual TCP check, or null if never checked yet.
   When the phone itself has no connection, S.offline is set and we clearly label the dot as cached. */
function statusDot(s){
  const state=Tunnel.health(s),cached=!!S.offline;
  const labels={unprovisioned:'Setup required',maintenance:'Maintenance',unknown:'Not checked',online:'TCP reachable',offline:'Unreachable'};
  const latency=state==='online'&&Number.isFinite(s.latency_ms)?' · '+s.latency_ms+' ms':'';
  return `<span class="server-meta"><span class="dot ${state==='online'?'up':state==='offline'?'down':'wait'}"></span><span class="mut sm">${labels[state]}${latency}${cached?' (cached)':''}</span></span>`;
}
function srvCard(s){const sel=P.server===s.id,loc=[s.city,s.country].filter(Boolean).join(', '),configured=s.configured!==false&&s.status!=='unprovisioned',ready=Tunnel.eligible(s);
  return `<div class="card srv ${sel?'sel':''}"><div class="row"><div class="row" style="gap:8px">${Catalog?`<img class="flag" src="flags/${Catalog.flagCode(s)}.svg" alt="${esc(s.country||'Location')}">`:flagSvg(s.country)}<div><h3>${esc(s.name)}</h3><span class="mut sm">${esc(loc)}${s.protocol?' · '+esc(s.protocol):''}</span></div></div><span class="tag">${configured?esc(s.package_id||'standard'):'Location'}</span></div><div class="row">${statusDot(s)}</div>${!configured?'<p class="mut sm">No tunnel endpoint provisioned for this location. Add a server in the admin console.</p>':s.locked?`<button class="btn sm" data-a="tab" data-t="account">${ic('lock',16)} Membership required</button>`:`<div class="btns"><button class="btn sm ${sel?'primary':''}" ${ready?'':'disabled'} data-a="pick" data-id="${esc(s.id)}">${sel?ic('check',16)+' Selected':'Select'}</button><button class="btn sm" ${ready?'':'disabled'} data-a="vpnto" data-id="${esc(s.id)}">${ic('bolt',16)} Connect</button></div>`}</div>`}


const TAB={
home(){const sv=curSv();
  return `${top()}<div class="scr">${offB()}${S.info.maintenance?`<div class="banner">${esc(S.info.maintenance)}</div>`:''}${vpnHero(sv)}<div class="card"><button class="rw link" data-a="sub" data-s="vpnsetup" style="width:100%;border:0;background:none;padding:0;text-align:left"><span class="ri">${ic('gear',18)}</span><div class="rt"><b>VPN Setup</b><span class="mut sm">Create TLS, WebSocket, gRPC or direct tunnel profiles</span></div>${ic('chev',18)}</button></div>${memCard()}
  ${S.news.length?'<h2 class="sec">Announcements</h2>'+S.news.slice(0,3).map(n=>`<div class="card"><h3>${esc(n.title)}</h3><p class="mut">${esc(n.body)}</p></div>`).join(''):''}
  <h2 class="sec">Latest drops</h2>${files(S.files.slice(0,5))}</div>`},
library(){const l=S.files.filter(f=>S.filter==='all'||f.tier===S.filter);
  return `${top()}<div class="scr"><div class="chips">${['all','standard','premium','diamond'].map(t=>`<button class="chip ${S.filter===t?'on':''}" data-a="filter" data-t="${t}">${t}</button>`).join('')}</div>${files(l)}</div>`},
market(){return `${top()}<div class="scr"><h2 class="sec">Marketplace</h2><p class="mut" style="padding:0 4px">Buy single files without a membership.</p>${files(S.files.filter(f=>f.price_cents>0))}</div>`},
servers(){const nets=S.srv.networks,countries=[...new Set(S.srv.servers.map(s=>s.country).filter(Boolean))].sort(),protocols=[...new Set(S.srv.servers.filter(s=>s.configured!==false).map(s=>String(s.protocol||'').toLowerCase()).filter(Boolean))].sort();
  const l=S.srv.servers.filter(s=>(!P.network||s.network_id===P.network)&&(!S.country||s.country===S.country)&&(!S.protocol||String(s.protocol||'').toLowerCase()===S.protocol)&&(!S.query||[s.name,s.city,s.country,s.protocol].join(' ').toLowerCase().includes(S.query)));
  const configured=S.srv.servers.filter(s=>s.configured!==false&&s.status!=='unprovisioned').length;
  return `${top()}<div class="scr">${offB()}${S.srv.note?`<div class="banner">${esc(S.srv.note)}</div>`:''}
  <p class="location-summary mut sm">${countries.length} locations · ${configured} configured endpoints · ${S.srv.servers.filter(s=>Tunnel.health(s)==='online').length} TCP reachable</p>
  ${nets.length?`<div class="chips"><button class="chip ${!P.network?'on':''}" data-a="net" data-id="">All networks</button>${nets.map(n=>`<button class="chip ${P.network===n.id?'on':''}" data-a="net" data-id="${esc(n.id)}">${esc(n.name)}</button>`).join('')}</div>`:''}
  <div class="chips" aria-label="Country filter"><button class="chip ${!S.country?'on':''}" data-a="country" data-id="">All locations</button>${countries.map(c=>`<button class="chip ${S.country===c?'on':''}" data-a="country" data-id="${esc(c)}">${esc(c)}</button>`).join('')}</div>
  ${protocols.length?`<div class="chips"><button class="chip ${!S.protocol?'on':''}" data-a="protocol" data-id="">All protocols</button>${protocols.map(c=>`<button class="chip ${S.protocol===c?'on':''}" data-a="protocol" data-id="${esc(c)}">${esc(c.toUpperCase())}</button>`).join('')}</div>`:''}
  <input id="server-search" class="server-search" type="search" aria-label="Search server locations" placeholder="Search country, city or server" value="${esc(S.query)}">
  <div class="btns"><button class="btn primary" data-a="auto">${ic('bolt',18)} Auto select</button><button class="btn" data-a="refresh">${ic('refresh',18)} Refresh</button></div>
  <button class="btn" data-a="probe" ${S.probing?'disabled':''}>${ic('pulse',18)} ${S.probing?'Measuring…':'Test device latency'}</button>
  <button class="btn" data-a="sub" data-s="vpnsetup">${ic('gear',18)} VPN Setup</button>
  <label class="btn">${ic('lock',18)} Import configuration<input type="file" id="impf" accept=".monarch,.hat,.json,.txt,.conf" hidden></label>
  <div id="server-results">${l.length?l.map(srvCard).join(''):'<div class="empty">No servers match these filters.</div>'}</div>${S.imports.length?'<h2 class="sec">Imported files</h2>'+S.imports.map(impCard).join(''):''}${S.custom.length?'<h2 class="sec">Saved profiles</h2>'+S.custom.map(customCard).join(''):''}</div>`},

account(){return `${top()}<div class="scr">${memCard()}<div class="card list">${row('user','This device','Member #'+S.me.id+'. Your trial and membership are linked to this phone')}${nav('gear','Settings','Reconnect, updates, network and diagnostics','settings')}</div>
  ${plansBlock()}
  <h2 class="sec">Support</h2><div class="card"><input id="ts" placeholder="Subject"><textarea id="tm" rows="3" placeholder="How can we help?"></textarea><button class="btn" data-a="ticket">${ic('support',18)} Send message</button></div>
  ${S.tickets.map(t=>`<div class="card"><div class="row"><h3>${esc(t.subject)}</h3><span class="tag">${esc(t.status)}</span></div><p class="mut sm">${esc(t.message)}</p>${t.reply?`<p>${esc(t.reply)}</p>`:''}</div>`).join('')}
  </div>`}};
const SUB={
analytics(){const on=S.vpn.state==='connected';return `${subTop('Analytics')}<div class="scr"><p class="mut sm" style="padding:0 4px">${on?'Native app UID traffic, including engine/control traffic; not exact TUN byte accounting.':'Connect to see native app UID traffic. Your history stays on this phone.'}</p><div id="anlive" style="display:grid;gap:14px">${liveHtml()}</div></div>`},
vpnsetup(){return `${subTop('VPN Setup')}<div class="scr">${setupForm()}${S.custom.length?'<h2 class="sec">My setups</h2>'+S.custom.map(customCard).join(''):''}</div>`},
plans(){return `${subTop('Membership')}<div class="scr">${memCard(false)}${plansBlock()}</div>`},
settings(){return `${subTop('Settings')}<div class="scr"><div class="card list">
  ${row('refresh','Auto reconnect','Retry a saved profile up to three times while the app is open',tgl('reconnect'))}
  ${row('list','Profile updates','Refresh servers automatically when Monarch opens',tgl('updates'))}
  ${row('bell','Connection alerts','Warn me before my membership ends',tgl('alerts'))}
  ${row('bolt','Smart network optimizer','Prefer recent health checks and measured latency, then server priority',tgl('optimizer'))}</div>
  <div class="card list">${nav('chart','Analytics','Data in and out, live and by day','analytics')}${nav('signal','Network options','Choose the network your servers are matched to','network')}${nav('pulse','Diagnostics','Check connection, session and server list','diagnostics')}${nav('list','Activity logs','Recent events on this device','logs')}${nav('download','Update center','Check for a newer version of Monarch','update')}${nav('info','About and support','Version, contact and credits','about')}</div>
  <p class="foot" style="text-align:center;margin:0">${esc(API.replace(/^https?:\/\//,''))}</p></div>`},
network(){const n=S.srv.networks,o=(id,t,d)=>`<div class="card opt ${(P.network||'')===id?'sel':''}" data-a="net" data-id="${esc(id)}" data-back="1"><div class="row"><div><h3>${esc(t)}</h3><span class="mut sm">${esc(d)}</span></div>${(P.network||'')===id?ic('check',20):''}</div></div>`;
  return `${subTop('Network options','settings')}<div class="scr"><p class="mut" style="padding:0 4px">Servers on the Servers tab are matched to the network you pick.</p>${o('','All networks','Show every published server')}${n.map(x=>o(x.id,x.name,x.detail||x.carrier)).join('')}${n.length?'':'<div class="empty">No networks are published yet. Check the Update center and try again.</div>'}</div>`},
diagnostics(){return `${subTop('Diagnostics','settings')}<div class="scr">${S.diag?`<div class="card list">${S.diag.map(([t,d,ok])=>row(ok?'check':'info',t,`<span class="${ok?'ok':'bad'}">${esc(d)}</span>`)).join('')}</div>`:'<div class="empty">Running checks...</div>'}<div class="card"><h3>Engine log</h3><p class="mut sm" style="white-space:pre-wrap;word-break:break-all;font-family:monospace;max-height:260px;overflow:auto">${esc((S.engLog||[]).slice(-40).join('\n')||'Nothing yet. Tap Connect, then open this screen again.')}</p></div><button class="btn" data-a="rundiag">${ic('refresh',18)} Run again</button></div>`},
logs(){const l=store.get('ml',[]);return `${subTop('Activity logs','settings')}<div class="scr"><div class="card list">${l.map(x=>`<div class="log"><span>${esc(x.m)}</span><span class="mut sm">${new Date(x.t).toLocaleString()}</span></div>`).join('')||'<div class="empty">No activity yet</div>'}</div><button class="btn" data-a="clrlog">Clear logs</button></div>`},
update(){const u=S.upd;let b='<div class="empty">Checking...</div>';
  if(u){if(u.error)b=`<div class="card"><p>${esc(u.error)}</p></div>`;else if(u.version_code>VER.code)b=`<div class="card"><div class="row"><h3>Version ${esc(u.version_name)}</h3><span class="tag">${u.required?'Required':'Available'}</span></div>${u.release_notes?`<p class="mut">${esc(u.release_notes)}</p>`:''}${u.size_bytes?`<p class="mut sm">${size(u.size_bytes)}</p>`:''}<button class="btn primary" data-a="getupd">${ic('download',18)} Download update</button></div>`;else b=`<div class="card"><p>You are on the latest version (${esc(VER.name)}).</p></div>`}
  return `${subTop('Update center','settings')}<div class="scr">${b}<button class="btn" data-a="chkupd">${ic('refresh',18)} Check again</button></div>`},
about(){return `${subTop('About and support','settings')}<div class="scr"><div class="card" style="text-align:center;justify-items:center">${logo(78)}<h2 class="brand" style="font-size:32px">Monarch</h2><p class="mut sm">Version ${esc(VER.name)} (build ${VER.code})</p></div><div class="card"><p>${esc(S.info.about||'Monarch is a native Android tunneling client with saved profiles and location-aware servers.')}</p>${S.info.support_contact?`<p class="mut sm">Support: ${esc(S.info.support_contact)}</p>`:''}</div><p class="foot" style="text-align:center;margin:0">Creators: KanAIRY x sir yawti</p></div>`}};
const TABS=[['home','Home','home'],['library','Library','library'],['market','Market','market'],['servers','Servers','globe'],['account','Account','user']];
function render(){
  const root=$('#root');if(document.getElementById('su_addr')){const draft=readSetupForm();for(const key of Object.keys(draft))if(draft[key]!==undefined)S.setupDraft[key]=draft[key]}const scroll=window.scrollY,animate=S.animate;root.className=animate?'anim':'';S.animate=false;
  if(S.blocked){root.innerHTML=`<div class="boot">${logo(84)}<p class="mut">${esc(S.blocked)}</p></div>`;return}
  if(!S.me){root.innerHTML=(localStorage.getItem('mw')?'':welcome())+`<div class="boot">${logo(84)}${S.loadErr?`<p class="mut">${esc(S.loadErr)}</p><div class="btns" style="width:270px"><button class="btn primary" data-a="retry">Try again</button><button class="btn" data-a="explore">Explore app</button></div>`:'<p class="mut">Opening Monarch</p>'}</div>`;return}
  root.innerHTML=(S.sub?SUB[S.sub]():TAB[S.tab]())+`<nav class="tabs" aria-label="Main navigation">${TABS.map(([k,l,i])=>`<button class="${!S.sub&&S.tab===k||S.sub&&k==='account'?'on':''}" data-a="tab" data-t="${k}">${ic(i,20)}<span>${l}</span></button>`).join('')}</nav>`;tick();if(S.sub==='vpnsetup')hydrateSetup();window.scrollTo(0,animate?0:scroll)}
function tick(){if(document.visibilityState==='hidden')return;document.querySelectorAll('.tm').forEach(e=>{const ms=new Date(e.dataset.exp)-Date.now();if(ms<=0){e.textContent='Expired';return}const d=Math.floor(ms/864e5),h=Math.floor(ms%864e5/36e5),m=Math.floor(ms%36e5/6e4),s=Math.floor(ms%6e4/1e3);e.textContent=`${d}d ${String(h).padStart(2,'0')}h ${String(m).padStart(2,'0')}m ${String(s).padStart(2,'0')}s`})}
setInterval(tick,1000);

/* ---------- actions ---------- */
async function diag(){S.diag=null;render();const r=[];let t=performance.now();
  try{await api('/api/health');r.push(['Server connection','Reachable in '+Math.round(performance.now()-t)+' ms',1])}catch(e){r.push(['Server connection',e.message,0])}
  try{const m=await api('/api/me');S.me=m;r.push(['Device','Registered as member #'+m.id,1],['Membership',m.active?cap(m.tier)+' is active':'Expired',m.active?1:0])}catch(e){r.push(['Session',e.message,0])}
  r.push(['Server list',S.srvErr||('Revision '+S.srv.revision+', '+S.srv.servers.length+' servers'),(!S.srvErr&&S.srv.servers.length)?1:0],['App version',VER.name+' (build '+VER.code+')',1]);const env=await envInfo();r.push(['App signature',env.cert||'Not available',env.cert?1:0],['Profile',env.userId===0?'Main profile':'Secondary space',env.userId===0?1:0],['Last sync',S.lastErr||'OK',S.lastErr?0:1]);const caps=S.capabilities;if(caps){r.push(['Native engine',caps.engine+' '+(caps.engineVersion||'')+(caps.runtimeAvailable?' · assets present':' · engine assets missing'),!!caps.runtimeAvailable],['Native protocols',(caps.protocols||[]).join(', '),1],['DNS routing','DNS forwarded over TCP through selected proxy; bootstrap may use system DNS',1],['IPv6','Blocked for covered apps, not forwarded',1],['Kill switch','Not built in. Use Android always-on / block without VPN where supported',0],['Traffic counters','Approximate app UID transport bytes, not exact TUN bytes',1])}else r.push(['Native engine','Install the Android build to use the device-wide tunnel',0]);S.diag=r;try{const V=PL('MonarchVpn');S.engLog=V?((await V.logs()).lines||[]):[]}catch{S.engLog=[]}log('Ran diagnostics');render()}
async function chkupd(){S.upd=null;render();try{S.upd=await api('/api/v1/app/update');log('Checked for updates')}catch(e){S.upd={error:e.message}}render()}
async function pay(kind,ref,coupon){const r=await api('/api/pay',{method:'POST',body:{kind,ref,coupon}});if(r.done){toast('Applied. Enjoy Monarch');await load();return}log('Opened secure payment');window.open(r.url,'_system')}
function gauge(label,val,max){
  const L=Math.PI*70,f=Math.min(1,val/Math.max(max,1));let t='';
  for(let i=0;i<=20;i++){const a=Math.PI*(1-i/20),r2=i%5===0?87:83,x=80+Math.cos(a)*78,y=90-Math.sin(a)*78,x2=80+Math.cos(a)*r2,y2=90-Math.sin(a)*r2;t+=`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(255,255,255,${i%5===0?.6:.25})" stroke-width="1"/>`}
  const v=val/1024,txt=v<1000?v.toFixed(1):(v/1024).toFixed(2),unit=v<1000?'KB/s':'MB/s';
  return `<div class="gauge"><svg viewBox="0 0 160 104"><path d="M10 90A70 70 0 0 1 150 90" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="7" stroke-linecap="round"/><path d="M10 90A70 70 0 0 1 150 90" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(L*f).toFixed(1)} ${L.toFixed(1)}"/>${t}<text x="80" y="74" text-anchor="middle" class="gv">${txt}</text><text x="80" y="90" text-anchor="middle" class="gu">${unit}</text></svg><span class="gl">${label}</span></div>`}
function liveChart(){
  const W=320,H=120,n=60,d=NET.downs,u=NET.ups,max=Math.max(8192,...d,...u)*1.15;
  const pt=a=>a.map((v,i)=>[((n-a.length+i)/(n-1))*W,H-4-(v/max)*(H-14)]);
  const line=a=>a.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join('');
  const D=pt(d),U=pt(u);let grid='';
  for(let i=0;i<4;i++){const y=(4+i*(H-8)/3).toFixed(1);grid+=`<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 5"/>`}
  for(let i=1;i<6;i++)grid+=`<line y1="0" y2="${H}" x1="${i*W/6}" x2="${i*W/6}" stroke="rgba(255,255,255,.05)"/>`;
  const last=D[D.length-1];
  return `<svg viewBox="0 0 ${W} ${H}" class="lchart"><defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>${grid}${D.length>1?`<path d="${line(D)}L${last[0].toFixed(1)} ${H}L${D[0][0].toFixed(1)} ${H}Z" fill="url(#ag)"/><path d="${line(D)}" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="6" stroke-linejoin="round"/><path d="${line(D)}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>`:''}${U.length>1?`<path d="${line(U)}" fill="none" stroke="rgba(255,255,255,.65)" stroke-width="1.4" stroke-dasharray="4 3"/>`:''}${last?`<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="#fff"/>`:''}</svg>`}
function weekBars(){
  const days=[];for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);days.push([d,usage[dayKey(d)]||[0,0]])}
  const max=Math.max(1,...days.map(x=>x[1][0]+x[1][1])),W=320,H=110,bw=28,gap=(W-7*bw)/8;
  return `<svg viewBox="0 0 ${W} ${H+18}" class="wbars">`+days.map(([d,v],i)=>{const x=gap+i*(bw+gap),hi=(v[0]/max)*(H-8),ho=(v[1]/max)*(H-8);return `<rect x="${x.toFixed(1)}" y="${(H-hi).toFixed(1)}" width="${bw}" height="${(v[0]>0?Math.max(hi,2):0).toFixed(1)}" rx="5" fill="#fff"/><rect x="${x.toFixed(1)}" y="${(H-hi-ho-2).toFixed(1)}" width="${bw}" height="${(v[1]>0?Math.max(ho,2):0).toFixed(1)}" rx="5" fill="rgba(255,255,255,.4)"/><text x="${(x+bw/2).toFixed(1)}" y="${H+14}" text-anchor="middle" class="gu">${'SMTWTFS'[d.getDay()]}</text>`}).join('')+`</svg>`}
function usageTotals(){const t=usage[dayKey()]||[0,0],w=[0,0],a=[0,0];for(const v of Object.values(usage)){a[0]+=v[0];a[1]+=v[1]}for(let i=0;i<7;i++){const d=new Date();d.setDate(d.getDate()-i);const v=usage[dayKey(d)];if(v){w[0]+=v[0];w[1]+=v[1]}}return{t,w,a}}
function liveHtml(){const on=S.vpn.state==='connected',T=usageTotals(),pk=Math.max(262144,...NET.downs,...NET.ups)*1.25;
  return `<div class="card hud"><div class="row"><h3>Live traffic</h3><span class="tag">${on?'Online':'Idle'}</span></div><div class="gauges">${gauge('Download',NET.down,pk)}${gauge('Upload',NET.up,pk)}</div>${liveChart()}<div class="row sm mut"><span>Last 60 seconds</span><span>Solid in, dashed out</span></div></div>
  <div class="grid2"><div class="card hud tile"><span class="mut sm">Session in</span><b>${fmtB(on?NET.rx:0)}</b></div><div class="card hud tile"><span class="mut sm">Session out</span><b>${fmtB(on?NET.tx:0)}</b></div><div class="card hud tile"><span class="mut sm">Today in</span><b>${fmtB(T.t[0])}</b></div><div class="card hud tile"><span class="mut sm">Today out</span><b>${fmtB(T.t[1])}</b></div></div>
  <div class="card hud"><div class="row"><h3>Last 7 days</h3><span class="mut sm">${fmtB(T.w[0]+T.w[1])} total</span></div>${weekBars()}<div class="row sm mut"><span>Bright in, soft out</span><span>All time ${fmtB(T.a[0]+T.a[1])}</span></div></div>`}
function anUpdate(){const e=document.getElementById('anlive');if(e)e.innerHTML=liveHtml()}
function impCard(i){const ex=expired(i),ok=canTier(i.tier),loc=[i.city,i.country].filter(Boolean).join(', ');
  return `<div class="card srv ${P.server===i.id?'sel':''}"><div class="row"><div><h3>${esc(i.name)}</h3><span class="mut sm">${esc(loc)}${loc?' - ':''}${esc(i.protocol)}</span></div><span class="tag">${esc(i.tier||'standard')}</span></div>${i.note?`<p class="mut sm">${esc(i.note)}</p>`:''}<div class="tags">${ex?'<span class="tag bad">Expired</span>':i.exp?`<span class="tag dim">Until ${new Date(i.exp).toLocaleDateString()}</span>`:''}<span class="tag dim">Encrypted</span></div><div class="btns">${ex?'':ok?`<button class="btn sm primary" data-a="impgo" data-id="${esc(i.id)}">${ic('bolt',16)} Connect</button>`:`<button class="btn sm" data-a="tab" data-t="account">${ic('lock',16)} Upgrade to use</button>`}<button class="btn sm" style="flex:0 0 46px;padding:10px 0" data-a="impdel" data-id="${esc(i.id)}" aria-label="Remove">${ic('trash',16)}</button></div></div>`}

/* Builds a real Xray config client-side, in the exact formats the engine actually parses:
   query-param links for vless/trojan/ss, base64 JSON for vmess. Nothing here is simulated --
   every field maps to a real XrayConfigFactory.kt field, confirmed against that file. */
const SETUP_MODES = [
  ['direct','Direct Connection','Plain TCP, no disguise. Fastest, least likely to pass deep inspection.'],
  ['tcp-camo','HTTP camouflage (TCP)','Disguises the TCP stream to look like a plain HTTP request.'],
  ['host','Custom Host Header (HTTP)','WebSocket transport with your own Host header.'],
  ['sni','Custom SNI (TLS)','TLS with the server name expected by your configured endpoint.'],
  ['https','TLS','Verified TLS over TCP; server configuration must match.'],
  ['wss','WebSocket + TLS','WebSocket transport protected by verified TLS.'],
  ['grpc','gRPC + TLS','HTTP/2 gRPC transport; enter the matching service name.'],
];
function modeDefaults(mode){return Tunnel.MODES[mode]||Tunnel.MODES.direct}
function buildConfig(f){return Tunnel.buildConfig(f)}
function hydrateSetup(){
 const map={address:'su_addr',port:'su_port',id:'su_id',password:'su_pw',label:'su_label',host:'su_host',sni:'su_sni',path:'su_path',serviceName:'su_service',ssMethod:'su_ssmethod'};
 for(const [key,id] of Object.entries(map)){const el=document.getElementById(id);if(el&&S.setupDraft[key]!==undefined)el.value=S.setupDraft[key]}
}

function setupForm(){
  const m=S.setupMode,p=S.setupProto,needsId=p==='vless'||p==='vmess',needsPw=p==='trojan'||p==='ss';
  const modeLabel={direct:'',"tcp-camo":'CUSTOM PAYLOAD',host:'CUSTOM HOST',sni:'CUSTOM SNI',https:''}[m];
  const modeField=
    m==='tcp-camo'?`<input id="su_host" placeholder="Disguise as this host (optional)">`:
    m==='host'?`<input id="su_host" placeholder="Custom host" required>`:
    m==='sni'?`<input id="su_sni" placeholder="Custom SNI" required>`:'';
  return `<div class="card">
  <label class="fl">TUNNEL ENGINE<select id="su_engine" data-a="su_enginechange"><option value="xray" ${S.setupEngine==='xray'?'selected':''}>Xray / V2Ray</option><option value="ha" ${S.setupEngine==='ha'?'selected':''}>HA-compatible</option></select></label>
  ${S.setupEngine==='ha'?`<label class="fl">HA CONNECTION MODE<select id="ha_mode"><option value="ssh">SSH</option><option value="ssl_tls">SSL/TLS</option><option value="http_payload">HTTP proxy with payload</option><option value="dns_tunnel">DNS tunnel</option></select></label><label class="fl">HA PROFILE (JSON)<textarea id="ha-config" rows="7" placeholder='{"mode":"ssh","host":"vpn.example.com","port":22,"username":"user","password":"...","host_key_sha256":"SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'></textarea></label><label class="fl">CONNECTION NAME<input id="ha_label" placeholder="My HA server"></label><p class="mut sm">Replace the sample host-key pin with the actual SHA256 fingerprint from your server administrator. SSH, verified TLS/SNI-wrapped SSH and HTTP-payload SSH require a compatible SSH worker and carry TCP only. DNSTT DNS tunnel profiles can be validated but require a separate DNSTT client, server and DNS delegation.</p><div class="btns"><button class="btn" data-a="ha_validate">Validate HA profile</button><button class="btn primary" data-a="su_connect">Start HA tunnel</button></div>`:`
  <label class="fl">SELECT SERVER<div class="btns"><input id="su_addr" placeholder="Server address" style="flex:2"></div></label>
  <label class="fl">SELECT PORT<input id="su_port" value="443" placeholder="443" inputmode="numeric"></label>
  <label class="fl">PROTOCOL<select id="su_proto" data-a="su_protochange">${['vless','vmess','trojan','ss'].map(x=>`<option value="${x}" ${p===x?'selected':''}>${x.toUpperCase()}</option>`).join('')}</select></label>
  ${needsId?'<input id="su_id" placeholder="UUID">':''}
  ${needsPw?'<input id="su_pw" type="password" autocomplete="off" placeholder="Password">':''}
  <input id="su_label" placeholder="Name this server (optional)">
  <label class="fl">CONNECTION MODE<select id="su_mode" data-a="su_modechange">${SETUP_MODES.filter(([k])=>p!=='ss'||k==='direct').map(([k,l])=>`<option value="${k}" ${m===k?'selected':''}>${l}</option>`).join('')}</select></label>
  <p class="mut sm" style="margin-top:-6px">${esc((SETUP_MODES.find(x=>x[0]===m)||[,,''])[2])}</p>
  ${['host','wss','tcp-camo'].includes(m)?'<label class="fl">PATH<input id="su_path" placeholder="/"></label>':''}
  ${m==='wss'?'<label class="fl">HOST HEADER<input id="su_host" placeholder="Optional host header"></label>':''}
  ${m==='grpc'?'<label class="fl">SERVICE NAME<input id="su_service" placeholder="gRPC service name"></label>':''}
  ${p==='ss'?'<label class="fl">CIPHER<select id="su_ssmethod"><option>aes-256-gcm</option><option>aes-128-gcm</option><option>chacha20-ietf-poly1305</option></select></label>':''}
  ${modeField?`<label class="fl">${modeLabel}${modeField}</label>`:''}
  ${(m==='sni')?`<div class="rw" style="padding:4px 0">${tgl('su_insecure')}<div class="rt"><b>Allow self-signed certificate</b></div></div>`:''}
  <button class="btn primary" style="margin-top:4px" data-a="su_connect">${ic('bolt',16)} Start</button>
  <button class="btn sm" data-a="su_save">${ic('plus',16)} Save for later</button><p class="protocol-note mut sm">Xray protocols: VLESS, VMess, Trojan and Shadowsocks. Direct mode has no outer TLS; use a compatible encrypted profile on untrusted networks.</p>`}</div><div class="card"><h3>Paste a profile</h3><textarea id="profile-input" rows="4" aria-label="VPN share link or Xray JSON" placeholder="vless://, vmess://, trojan://, ss:// or Xray JSON"></textarea><button class="btn" data-a="pasteprofile">Import profile</button><p class="mut sm">Native validation is required before connecting. Browser profiles stay in this browser.</p></div>`
}
function readSetupForm(){
  return{mode:S.setupMode,proto:document.getElementById('su_proto').value,
    label:document.getElementById('su_label').value,
    address:document.getElementById('su_addr').value,port:document.getElementById('su_port').value,
    id:(document.getElementById('su_id')||{}).value,password:(document.getElementById('su_pw')||{}).value,
    host:(document.getElementById('su_host')||{}).value,sni:(document.getElementById('su_sni')||{}).value,
    path:(document.getElementById('su_path')||{}).value,serviceName:(document.getElementById('su_service')||{}).value,ssMethod:(document.getElementById('su_ssmethod')||{}).value,allowInsecure:P.su_insecure||false}
}
function customCard(c){
  return `<div class="card srv ${P.server===c.id?'sel':''}"><div class="row"><div><h3>${esc(c.name)}</h3><span class="mut sm">${esc(c.mode)} - ${esc(String(c.proto||'Xray').toUpperCase())}</span></div><span class="tag dim">My setup</span></div><div class="btns"><button class="btn sm primary" data-a="customgo" data-id="${esc(c.id)}">${ic('bolt',16)} Connect</button><button class="btn sm" style="flex:0 0 46px;padding:10px 0" data-a="customdel" data-id="${esc(c.id)}" aria-label="Remove">${ic('trash',16)}</button></div></div>`
}

async function importProfileText(text,label){
  const value=String(text||'').trim();if(!value)throw new Error('The selected profile is empty');if(value.length>300000)throw new Error('This profile is too large');
  const V=PL('MonarchVpn');let config=value,name=label||'Imported profile',engine='xray',proto='xray';
  const looksHa=value.startsWith('{')&&(/\"(mode|connection_mode|host_key_sha256|fingerprint)\"\s*:/i.test(value));
  if(looksHa||/^(ssh:\/\/)/i.test(value)||(!/^(vless|vmess|trojan|ss|socks5|http|https):\/\//i.test(value)&&!value.startsWith('{'))){
    if(!window.MonarchHaImport)throw new Error('HA profile importer is unavailable');
    const parsed=window.MonarchHaImport.parse(value,label);engine='ha';proto=parsed.mode;name=parsed.name;config=JSON.stringify(parsed.config);
    if(V&&V.validateHaConfig){const checked=await V.validateHaConfig({config});config=checked.config||config;}
    else if(!parsed.config.host||!parsed.config.port)throw new Error('HA profile needs a server host and port');
  }else{
    if(!/^(vless|vmess|trojan|ss|socks5|http|https):\/\//i.test(value)&&!value.startsWith('{'))throw new Error('Unsupported profile format');
    if(V&&V.validateConfig){const r=await V.validateConfig({config:value,label:name});config=r.config||r.configJson||value;name=r.label||name}
    else if(value.startsWith('{')){const json=JSON.parse(value);if(!Array.isArray(json.outbounds)||!json.outbounds.length)throw new Error('Xray JSON needs at least one outbound')}
    proto=(value.match(/^([a-z0-9]+):/i)||[])[1]||'xray';
  }
  S.custom.unshift({id:'c'+crypto.randomUUID(),name,mode:'imported',proto,engine,config});S.custom=S.custom.slice(0,30);await saveProfiles();toast('Imported '+name+(engine==='ha'?' · HA profile':'')+(!V?' — validate in the Android app before use':''));render();
}
async function importFile(f){
  if(!f)return;if(f.size>300000)throw new Error('This file is too large');
  if(!f.name.toLowerCase().endsWith('.monarch'))return importProfileText(await f.text(),f.name.replace(/\.[^.]+$/,''));
  const V=PL('MonarchVpn');if(!V)throw new Error('Encrypted .monarch files can only be opened in the Android app');
  const u=new Uint8Array(await f.arrayBuffer());let bin='';for(let k=0;k<u.length;k++)bin+=String.fromCharCode(u[k]);
  const m=await V.importConfig({data:btoa(bin)});S.imports=[{id:'i'+crypto.randomUUID(),...m,blob:btoa(bin)},...S.imports].slice(0,30);await saveProfiles();log('Imported '+m.name);toast('Imported '+m.name);render();
}

document.addEventListener('change',async e=>{
  if(e.target&&e.target.id==='impf'){try{await importFile(e.target.files[0])}catch(err){toast(err.message)}e.target.value='';return}
  const t=e.target.closest('[data-a]');if(t&&A[t.dataset.a]){try{await A[t.dataset.a](t.dataset,t)}catch(err){toast(err.message)}}
});
async function guardEnv(){const e=await envInfo();if(e.emulator)S.blocked='Monarch cannot run on an emulator.';else if(e.userId!==0)S.blocked='Monarch cannot run in a cloned app or a second space. Please use it on your main profile.';if(S.blocked)render()}
let connectionIntent=false,retryAttempt=0,retryTimer=null,pollTimer=null,pollBusy=false;
async function connectVpn(id,imp,automatic=false){
  const B=PL('MonarchVpn');if(!B)throw new Error('Device-wide tunneling requires the installed Android app');
  if(!isActive())throw new Error('Your membership has ended. Choose a plan in Account');
  const selected=imp?imp.id:(id||P.server);
  const custom=imp?null:S.custom.find(x=>x.id===selected);
  if(!imp)imp=S.imports.find(x=>x.id===selected);
  let server,args;
  if(custom){server=custom;args={engine:custom.engine||'xray',config:custom.config,label:custom.name}}
  else if(imp){if(expired(imp))throw new Error('This configuration has expired');if(!canTier(imp.tier))throw new Error('Your plan does not include this file');server=imp;args={engine:imp.engine_type||'xray',blob:imp.blob,label:imp.name}}
  else{server=S.srv.servers.find(x=>x.id===selected);if(server&&!Tunnel.eligible(server))throw new Error('This server is unavailable, unprovisioned or locked');if(!server&&!id)server=autoPick();if(!server)throw new Error('No configured endpoint is available. Import a profile or provision a server');args={blob:server.blob,label:server.name,engine:server.engine_type||'xray'}}
  clearTimeout(retryTimer);if(!automatic)retryAttempt=0;connectionIntent=true;P.server=server.id;savePrefs();S.vpn={state:'starting',message:'Preparing secure tunnel',uptimeMs:0,label:server.name};render();
  try{await B.connect(args);log('Connecting to '+server.name);schedulePoll(150)}catch(e){connectionIntent=false;S.vpn={state:'error',message:e.message||'Could not connect',uptimeMs:0,label:server.name};render();throw e}
}
function schedulePoll(delay){clearTimeout(pollTimer);if(document.visibilityState!=='hidden')pollTimer=setTimeout(pollVpn,delay)}
async function pollVpn(){
  if(pollBusy)return;const B=PL('MonarchVpn');if(!B||document.visibilityState==='hidden')return;
  pollBusy=true;
  try{const st=await B.status(),changed=st.state!==S.vpn.state||st.message!==S.vpn.message;S.vpn=st;netTick(st);
    if(changed){log('VPN '+st.state+(st.message?': '+st.message:''));if(S.me&&!S.sub&&(S.tab==='home'||S.tab==='servers'))render()}
    if(st.state==='connected'){retryAttempt=0;const e=document.querySelector('.vpn-time');if(e)e.textContent=fmtUp(st.uptimeMs);const sp=document.querySelector('.vpn-speed');if(sp)sp.textContent='In '+fmtR(NET.down)+'   Out '+fmtR(NET.up)}
    if(S.sub==='analytics')anUpdate();
    if(changed&&st.state==='error'&&connectionIntent&&P.reconnect&&retryAttempt<3&&isActive()){const delay=Math.min(15000,2000*2**retryAttempt++);log('Reconnect attempt '+retryAttempt+' scheduled');retryTimer=setTimeout(()=>{if(connectionIntent&&P.reconnect)connectVpn(P.server,null,true).catch(e=>toast(e.message))},delay)}
  }catch(e){log('Native status unavailable: '+(e.message||'unknown error'))}finally{pollBusy=false;schedulePoll(S.vpn.state==='idle'?5000:1000)}
}
setInterval(async()=>{if(document.visibilityState==='hidden'||S.vpn.state!=='connected'||!S.token||S.preview)return;try{S.me=await api('/api/me')}catch{}if(!isActive()){connectionIntent=false;try{await PL('MonarchVpn').disconnect()}catch{}toast('Your membership has ended')}},60000);

async function register(){
  try{const d=await device();if(d.emulator)throw new Error('Monarch cannot run on an emulator');if(d.userId!==0)throw new Error('Monarch cannot run in a cloned app or a second space. Use your main profile');const r=await api('/api/auth/device',{method:'POST',body:{device:d}});
    if(!r.token||!r.user)throw new Error('Could not register this device');
    S.token=r.token;await tokenSave(r.token);S.me=r.user;S.loadErr=null;log('Device registered');render();load()}
  catch(e){S.loadErr=e.message+((!S.token&&String(e.message).startsWith('Cannot reach'))?'. The first launch needs internet to start your free trial':'');render()}}
const A={
 wel(){const v=document.querySelector('.veil');if(v)v.classList.add('leave');setTimeout(()=>{localStorage.setItem('mw','1');render()},700)},
 retry(){S.loadErr=null;render();S.token?load():register()},
 tab(d){S.tab=d.t;S.sub=null;S.animate=true;render()},
 sub(d){S.sub=d.s||null;S.animate=true;if(d.s==='diagnostics')diag();else if(d.s==='update')chkupd();else render()},
setmode(d){S.setupMode=d.id;render()},
 su_modechange(){S.setupDraft={...S.setupDraft,...readSetupForm()};S.setupMode=document.getElementById('su_mode').value;render()},
 async su_enginechange(){S.setupEngine=document.getElementById('su_engine').value;const V=PL('MonarchVpn');if(V)await V.selectEngine({engine:S.setupEngine});render()},
 async ha_validate(){const V=PL('MonarchVpn');if(!V)throw new Error('HA profile validation requires the Android app');let cfg;try{cfg=JSON.parse(document.getElementById('ha-config').value)}catch{throw new Error('Enter a valid JSON HA profile')}cfg.mode=document.getElementById('ha_mode').value;const o=await V.validateHaConfig({config:JSON.stringify(cfg)});toast('HA '+o.mode.replace('_',' ')+' profile '+(o.runtimeAvailable?'is valid and supported by this build':'is valid; its separate runtime is not bundled yet')+'.');},
 su_protochange(){S.setupDraft={...S.setupDraft,...readSetupForm()};S.setupProto=document.getElementById('su_proto').value;if(S.setupProto==='ss')S.setupMode='direct';render()},
 pasteprofile(){return importProfileText(document.getElementById('profile-input').value)},
 country(d){S.country=d.id;render()},protocol(d){S.protocol=d.id;render()},probe:probeLocations,
 explore(){enterPreview();render()},
 async su_connect(){let cfg,label='My setup',engine=S.setupEngine;try{if(engine==='ha'){try{cfg=JSON.parse(document.getElementById('ha-config').value)}catch{throw new Error('Enter a valid JSON HA profile')}cfg.mode=document.getElementById('ha_mode').value;const V=PL('MonarchVpn');if(!V)throw new Error('HA connection requires the installed Android app');const check=await V.validateHaConfig({config:JSON.stringify(cfg)});if(!check.runtimeAvailable)throw new Error('This build does not include the DNSTT DNS tunnel runtime yet');cfg=JSON.stringify(cfg);label=document.getElementById('ha_label')?.value||('HA '+check.mode.replace('_',' '));}else{const f=readSetupForm();cfg=buildConfig(f);label=f.label||'My setup'}}catch(e){toast(e.message);return}
   const B=PL('MonarchVpn');if(!B){toast('Connecting works in the installed Monarch app');return}
   if(!isActive()){toast('Your membership has ended. Choose a plan in Account');return}
   connectionIntent=true;retryAttempt=0;S.vpn={state:'starting',message:'Starting '+engine.toUpperCase(),uptimeMs:0,label};render();
   try{await B.connect({engine,config:cfg,label});log('Connecting with an unsaved setup (auto reconnect requires a saved profile)');schedulePoll(150)}
   catch(e){connectionIntent=false;S.vpn={state:'error',message:e.message||'Could not connect',uptimeMs:0,label:''};render()}},
 async su_save(){let cfg,f;try{f=readSetupForm();cfg=buildConfig(f)}catch(e){toast(e.message);return}
   const c={id:'c'+Date.now(),name:f.label||(f.proto.toUpperCase()+' '+f.address),mode:f.mode,proto:f.proto,config:cfg};
   S.custom=[c,...S.custom].slice(0,20);await saveProfiles();toast('Saved');render()},
 customgo(d){return connectVpn(d.id)},
 async customdel(d){S.custom=S.custom.filter(x=>x.id!==d.id);await saveProfiles();if(P.server===d.id){P.server=null;savePrefs()}toast('Removed');render()},
 tg(d){P[d.k]=!P[d.k];savePrefs();if(d.k==='optimizer'&&P.server)autoPick();render()},
 net(d){P.network=d.id||null;const ok=S.srv.servers.find(s=>s.id===P.server&&!s.locked&&(!P.network||s.network_id===P.network));if(!ok)autoPick();savePrefs();log('Network set to '+(d.id||'all'));if(d.back)S.sub='settings';render()},
 pick(d){const row=S.srv.servers.find(x=>x.id===d.id);if(!Tunnel.eligible(row))throw new Error('This endpoint is not available');P.server=d.id;savePrefs();log('Selected server '+d.id);render()},
 auto(){const s=autoPick();toast(s?'Selected '+s.name:'No server available for your plan');render()},
 async refresh(){if(S.preview){toast('Preview shows bundled locations. Configure the Android API to sync live servers');return}await loadServers();render();toast(S.srvErr?'Showing cached servers':'Server list updated')},
 filter(d){S.filter=d.t;render()},
 async vpn(){const st=S.vpn.state;if(st==='connected'||st==='starting'){connectionIntent=false;clearTimeout(retryTimer);S.vpn.message='Disconnecting';await PL('MonarchVpn').disconnect();schedulePoll(100);return}await connectVpn()},
 vpnto(d){return connectVpn(d.id)},
 impgo(d){return connectVpn(null,S.imports.find(x=>x.id===d.id))},
 async impdel(d){S.imports=S.imports.filter(x=>x.id!==d.id);await saveProfiles();if(P.server===d.id){P.server=null;savePrefs()}toast('Removed');render()},
 async react(d){await api(`/api/files/${d.id}/react`,{method:'POST',body:{kind:d.k}});S.files=await api('/api/files');render()},
 async dl(d){const r=await api(`/api/files/${d.id}/link`);log('Download started');window.open(r.url,'_system')},
 buy(d){return pay('file',d.id)},
 plan(d){return pay('plan',d.t,($('#cp')||{}).value)},
 async ticket(){await api('/api/tickets',{method:'POST',body:{subject:$('#ts').value,message:$('#tm').value}});S.tickets=await api('/api/tickets');render();toast('Message sent. We will reply here')},
 rundiag:diag,chkupd,getupd(){window.open(S.upd.apk_url,'_system')},
 clrlog(){store.set('ml',[]);render()},
 out(){out()}};
document.addEventListener('click',async e=>{const t=e.target.closest('[data-a]');if(!t||t.tagName==='SELECT'||t.disabled||!A[t.dataset.a])return;try{await A[t.dataset.a](t.dataset,t)}catch(err){toast(err.message)}});
let resumeBusy=false,lastResume=0,searchTimer;
document.addEventListener('input',e=>{if(e.target.id!=='server-search')return;S.query=e.target.value.trim().toLowerCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>{const el=document.getElementById('server-results');if(!el)return;const l=S.srv.servers.filter(s=>(!P.network||s.network_id===P.network)&&(!S.country||s.country===S.country)&&(!S.protocol||String(s.protocol||'').toLowerCase()===S.protocol)&&[s.name,s.city,s.country,s.protocol].join(' ').toLowerCase().includes(S.query));el.innerHTML=l.map(srvCard).join('')||'<div class="empty">No matching locations.</div>'},120)});
document.addEventListener('visibilitychange',async()=>{
 if(document.visibilityState==='hidden'){clearTimeout(pollTimer);if(usageDirty)flushUsage();return}
 schedulePoll(0);tick();if(S.preview||!S.token||!S.me||resumeBusy||Date.now()-lastResume<30000)return;
 resumeBusy=true;lastResume=Date.now();try{S.me=await api('/api/me');if(P.updates)await loadServers(true);saveCache();if(!document.querySelector('input:focus,textarea:focus,select:focus'))render()}catch{}finally{resumeBusy=false}
});
window.addEventListener('pagehide',()=>{if(usageDirty)flushUsage()});

const SB=PL('StatusBar');if(SB){try{SB.setOverlaysWebView({overlay:false});SB.setBackgroundColor({color:'#000000'});SB.setStyle({style:'DARK'})}catch{}}
function enterPreview(){S.preview=true;S.me={id:'preview',tier:'standard',expires_at:'1970-01-01T00:00:00Z',active:false};S.loadErr=null;S.srv.servers=Catalog.merge(window.MONARCH_SERVERS||[],[],false);localStorage.setItem('mw','1')}
window.addEventListener('online',()=>{if(!S.preview)S.token?load():register()});
(async()=>{
 await restoreProfiles();
 const native=PL('MonarchVpn');if(native&&native.capabilities)try{S.capabilities=await native.capabilities()}catch{}
 const t=await tokenLoad();
 if(!native&&!t){enterPreview();render();return}
 if(t&&t.length>30){S.token=t;const c=store.get('mc',null);if(c&&c.me)Object.assign(S,{me:c.me,files:c.files||[],news:c.news||[],plans:c.plans||[],tickets:c.tickets||[],info:c.info||{},srv:c.srv||S.srv})}
 render();await guardEnv();if(!S.blocked){if(S.token)load();else register()}
})().catch(e=>{S.loadErr=e.message;render()});

pollVpn();
})();
