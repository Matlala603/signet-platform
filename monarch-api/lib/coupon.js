'use strict';
/* Creates a payment. When a coupon is used its row is locked, and unpaid orders from the last
   30 minutes count against the limit, so parallel requests cannot oversubscribe it. A member's own
   earlier unpaid order does not count against them, so retrying checkout works. */
async function createPayment(pool,{userId,kind,ref,amount,coupon,token}){
  const code=String(coupon||'').trim().toUpperCase();
  const c=await pool.connect();
  try{
    await c.query('begin');
    if(code){
      const{rows:[cp]}=await c.query('select * from coupons where code=$1 and active and (expires_at is null or expires_at>now()) for update',[code]);
      let ok=!!cp;
      if(ok&&cp.max_uses>0){
        const{rows:[{n}]}=await c.query("select count(*)::int as n from payments where coupon=$1 and status='pending' and amount_cents>0 and user_id<>$2 and created_at>now()-interval '30 minutes'",[code,userId]);
        ok=cp.used+n<cp.max_uses;
      }
      if(!ok){await c.query('rollback');return{error:'This coupon is invalid or expired'}}
      amount=Math.round(amount*(100-cp.percent)/100);
    }
    const{rows:[p]}=await c.query('insert into payments(user_id,kind,ref,amount_cents,coupon,token) values($1,$2,$3,$4,$5,$6) returning id',[userId,kind,ref,amount,code||null,token]);
    await c.query('commit');
    return{id:p.id,amount};
  }catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}
}
module.exports={createPayment};
