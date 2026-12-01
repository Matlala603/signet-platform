'use strict';
/* Free-trial settings. Neither replaces real accounts: a factory-reset phone still looks new. */
const int=(v,d,min,max)=>{const n=Number(v);return String(v??'').trim()!==''&&Number.isInteger(n)&&n>=min&&n<=max?n:d};
const trialDays=v=>int(v,3,0,90);
/* Counted in memory per server process. 0 turns the limit off. The default is generous because
   mobile carriers put many phones behind one address. */
function signupLimit(max,now=Date.now){
  const cap=int(max,20,0,100000),seen=new Map();let day=0;
  return{take(ip){
    if(!cap)return true;
    const today=Math.floor(now()/86400000);if(today!==day){seen.clear();day=today}
    const n=seen.get(ip)||0;if(n>=cap)return false;
    seen.set(ip,n+1);return true;
  }};
}
module.exports={trialDays,signupLimit};
