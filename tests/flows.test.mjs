import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.mjs';

test('player, finance, sportsbook, roulette and support flow stay balanced',async()=>{
 const {server,db}=createApp({adminEmail:'admin@example.test',adminPassword:'long-admin-password-123'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(path,method='GET',data,cookie='')=>{const response=await fetch(base+path,{method,headers:{'content-type':'application/json',cookie},body:data===undefined?undefined:JSON.stringify(data)});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}};
 try{
  assert.equal((await call('/api/auth/register','POST',{email:'player@example.test',password:'long-player-password-123'})).status,201);
  const player=(await call('/api/auth/login','POST',{email:'player@example.test',password:'long-player-password-123'})).cookie;
  const admin=(await call('/api/auth/login','POST',{email:'admin@example.test',password:'long-admin-password-123'})).cookie;
  assert.equal((await call('/api/admin/deposits','GET',undefined,player)).status,401);
  assert.equal((await call('/api/deposits','POST',{amountCents:10000,requestId:'deposit-1'},player)).status,201);
  assert.equal((await call('/api/admin/deposits/1/approve','POST',{},admin)).status,200);
  assert.equal((await call('/api/admin/deposits/1/approve','POST',{},admin)).status,409);
  assert.equal((await call('/api/deposits','POST',{amountCents:10000,requestId:'deposit-1'},player)).data.replay,true);
  assert.equal((await call('/api/deposits','POST',{amountCents:9000,requestId:'deposit-1'},player)).status,409);
  assert.equal((await call('/api/wallet','GET',undefined,player)).data.balanceCents,10000);
  assert.equal((await call('/api/withdrawals','POST',{amountCents:20000,requestId:'too-much'},player)).data.error,'INSUFFICIENT_FUNDS');
  assert.equal((await call('/api/withdrawals','GET',undefined,player)).data.items.length,0);
  assert.equal((await call('/api/withdrawals','POST',{amountCents:1500,requestId:'withdrawal-1'},player)).status,201);
  assert.equal((await call('/api/admin/withdrawals/1/reject','POST',{},admin)).status,200);
  assert.equal((await call('/api/wallet','GET',undefined,player)).data.balanceCents,10000);
  assert.equal((await call('/api/admin/markets','POST',{title:'Demo Match',selection:'Home',oddsMilli:2400},admin)).status,201);
  assert.equal((await call('/api/bets','POST',{marketId:1,stakeCents:1000,requestId:'bet-1'},player)).status,201);
  assert.equal((await call('/api/admin/markets/1/settle','POST',{result:'won'},admin)).status,200);
  assert.equal((await call('/api/bets','POST',{marketId:1,stakeCents:1000,requestId:'bet-1'},player)).data.replay,true);
  assert.equal((await call('/api/bets','POST',{marketId:1,stakeCents:2000,requestId:'bet-1'},player)).status,409);
  assert.equal((await call('/api/wallet','GET',undefined,player)).data.balanceCents,11400);
  const round=await call('/api/casino/roulette','POST',{requestId:'round-1',guess:7,stakeCents:100},player);
  const replay=await call('/api/casino/roulette','POST',{requestId:'round-1',guess:7,stakeCents:100},player);
  assert.equal(round.status,200);assert.equal(replay.data.id,round.data.id);
  assert.equal((await call('/api/casino/roulette','POST',{requestId:'round-1',guess:8,stakeCents:100},player)).status,409);
  assert.equal((await call('/api/support','POST',{subject:'Withdrawal',body:'Please check my request'},player)).status,201);
  assert.equal((await call('/api/admin/support','GET',undefined,admin)).data.items.length,1);
  assert.equal((await call('/api/admin/support/1/messages','POST',{body:'We are checking it'},admin)).status,201);
  assert.equal((await call('/api/support/1/messages','GET',undefined,player)).data.items.length,2);
  assert.equal((await call('/api/admin/journal','GET',undefined,admin)).data.items.every(x=>x.posting_count===2&&x.posting_total===0),true);
  const bad=db.prepare('SELECT journal_id,sum(amount_cents) total,count(*) legs FROM postings GROUP BY journal_id HAVING total<>0 OR legs<>2').all();assert.deepEqual(bad,[]);
 }finally{await new Promise(resolve=>server.close(resolve));db.close()}
});
