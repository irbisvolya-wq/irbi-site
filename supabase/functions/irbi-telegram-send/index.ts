import postgres from 'npm:postgres@3.4.7';
import {deliverTelegram} from './delivery.js';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL')!,{max:2,prepare:false,idle_timeout:10,connect_timeout:10});
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
 const supplied=req.headers.get('authorization')?.replace(/^Bearer /,'')||'';
 if(!/^[a-f0-9-]{72}$/.test(supplied))return reply(401,{error:'unauthorized'});
 let conn:any;let locked=false;
 try{
  conn=await sql.reserve();
  const authorized=await conn`select exists(select 1 from vault.decrypted_secrets where name='irbi_telegram_worker_token' and decrypted_secret=${supplied}) as ok`;
  if(!authorized[0]?.ok)return reply(401,{error:'unauthorized'});
  const settings=await conn`select enabled from private.irbi_telegram_settings where singleton`;
  if(!settings[0]?.enabled)return reply(200,{enabled:false,sent:0});
  const token=Deno.env.get('TELEGRAM_BOT_TOKEN'),chatId=Deno.env.get('IRBI_TELEGRAM_CHAT_ID');
  if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token||'')||!/^-[1-9]\d*$|^[1-9]\d*$/.test(chatId||''))return reply(503,{error:'telegram_not_configured'});
  const lock=await conn`select pg_try_advisory_lock(149480701,1702) as ok`;if(!lock[0]?.ok)return reply(200,{busy:true});locked=true;
  // A crash after delivery is ambiguous: never automatically send it again.
  await conn`update public.notification_outbox set status='uncertain',last_error='delivery_interrupted' where channel='telegram' and status='processing' and attempt_started_at<clock_timestamp()-interval '2 minutes'`;
  const rows=await conn`with selected as (
   select id from public.notification_outbox where channel='telegram' and status='pending' and scheduled_at<=now() and attempts<5 order by scheduled_at,id for update skip locked limit 3
  ) update public.notification_outbox o set status='processing',attempts=attempts+1,attempt_started_at=clock_timestamp() from selected where o.id=selected.id returning o.*`;
  const counts={sent:0,pending:0,failed:0,uncertain:0};
  for(const row of rows){
   const staff=await conn`select 1 from public.profiles where id=${row.recipient_id} and role in ('admin','dispatcher')`;
   if(!staff.length){await conn`update public.notification_outbox set status='cancelled',last_error='recipient_no_longer_staff' where id=${row.id} and status='processing'`;continue;}
   const result=await deliverTelegram({token,chatId,payload:row.payload});
   if(result.state==='pending'&&row.attempts>=5){result.state='failed';result.error='telegram_retry_limit';}
   await conn`update public.notification_outbox set status=${result.state},last_error=${result.error??null},provider_message_id=${result.messageId??null},sent_at=${result.state==='sent'?new Date():null},scheduled_at=case when ${result.state==='pending'} then clock_timestamp()+make_interval(secs=>${result.retryAfter??0}::integer) else scheduled_at end where id=${row.id} and status='processing'`;
   counts[result.state as keyof typeof counts]++;
  }
  return reply(200,{enabled:true,processed:rows.length,...counts});
 }catch{return reply(503,{error:'delivery_worker_error'});}
 finally{if(conn){if(locked)try{await conn`select pg_advisory_unlock(149480701,1702)`;}catch{}conn.release();}}
});
