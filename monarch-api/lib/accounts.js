'use strict';
/* Moves the phone on account `from` onto account `to` and removes `from`. Run inside a transaction.
   Returns an error message, or null when done. */
async function movePhone(c,to,from){
  const{rows}=await c.query('select * from users where id in($1,$2) for update',[to,from]);
  const src=rows.find(u=>u.id===from),dst=rows.find(u=>u.id===to);
  if(!src||!dst)return 'Member not found';
  if(!src.device_hash)return 'That member has no phone to move';
  if(src.banned||dst.banned)return 'Unban the member first';
  const{rows:[{n}]}=await c.query("select (select count(*) from purchases where user_id=$1)+(select count(*) from payments where user_id=$1 and status='complete') as n",[from]);
  if(+n>0)return 'That record has its own purchases or payments, so it was not removed';
  await c.query('update tickets set user_id=$1 where user_id=$2',[to,from]);
  await c.query('update payments set user_id=null where user_id=$1',[from]);
  await c.query('delete from users where id=$1',[from]);
  await c.query('update users set device_hash=$2,manufacturer=$3,model=$4,os_version=$5,app_version=$6,platform=$7,cert=$8,last_seen=$9 where id=$1',[to,src.device_hash,src.manufacturer,src.model,src.os_version,src.app_version,src.platform,src.cert,src.last_seen]);
  return null;
}
module.exports={movePhone};
