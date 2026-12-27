import {normalizePhone,customerCreateProperties,stageFor} from './mapping.js';
import postgres from "npm:postgres@3.4.7";
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const sql=postgres(Deno.env.get("SUPABASE_DB_URL")!,{max:2,prepare:false,idle_timeout:10,connect_timeout:10});
class SyncError extends Error {}
async function hub(path:string,method:string,body?:unknown){
 const token=Deno.env.get("HUBSPOT_ACCESS_TOKEN");
 if(!token)throw new SyncError("hubspot_token_missing");
 let r:Response;
 try{r=await fetch("https://api.hubapi.com"+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});}
 catch{throw new SyncError("hubspot_network_unknown");}
 if(!r.ok){await r.body?.cancel();throw new SyncError("hubspot_http_"+r.status);}
 if(r.status===204)return {}; try{return await r.json();}catch{throw new SyncError("hubspot_response_unknown");}
}
async function find(propertyName:string,value:string){
 const data=await hub("/crm/v3/objects/contacts/search","POST",{filterGroups:[{filters:[{propertyName,operator:"EQ",value}]}],properties:["external_lead_id","external_customer_id"],limit:2});
 if(data.total>1)throw new SyncError("multiple_contacts_review");
 return data.results?.[0]??null;
}

async function syncEntities(conn:any){
 let synced=0,failed=0,review=0;
 const customers=await conn`
  select p.id,p.full_name,p.phone,p.updated_at,p.updated_at::text as source_version,u.email,m.crm_id,m.phase
  from public.profiles p join auth.users u on u.id=p.id
  left join private.irbi_hubspot_entity_links m on m.source_kind='customer' and m.source_id=p.id
  where p.role='customer'
  and coalesce(p.full_name,'') not ilike 'IRBI QA%' and (nullif(btrim(p.phone),'') is not null or u.email is not null)
  and coalesce(u.email,'') !~* '[.](test|invalid|example)$'
  and coalesce(m.phase,'pending')<>'review'
  and (m.source_updated_at is null or m.source_updated_at<p.updated_at)
  and (m.last_attempt_at is null or m.last_attempt_at<now()-interval '5 minutes')
  order by p.updated_at limit 2`;
 for(const p of customers){
  let phase=p.phase??'pending';
  await conn`insert into private.irbi_hubspot_entity_links(source_kind,source_id,attempts,last_attempt_at)
   values('customer',${p.id},1,now()) on conflict(source_kind,source_id) do update set attempts=irbi_hubspot_entity_links.attempts+1,last_attempt_at=now()`;
  try{
   let id=p.crm_id;
   if(!id){
    let match=await find('external_customer_id',p.id);
    if(!match&&p.email)match=await find('email',p.email.toLowerCase());
    const phone=normalizePhone(p.phone);
    if(!match&&phone)match=await find('phone',phone);
    if(!match&&p.phone&&p.phone!==phone)match=await find('phone',p.phone);
    if(match){
     const assigned=match.properties?.external_customer_id;
     if(assigned&&assigned!==p.id)throw new SyncError('customer_identity_conflict_review');
     id=String(match.id);
    }else{
     if(phase==='creating')throw new SyncError('ambiguous_create_review');
     if(!phone&&!p.email)throw new SyncError('invalid_contact_review');
     await conn`update private.irbi_hubspot_entity_links set phase='creating' where source_kind='customer' and source_id=${p.id}`;
     phase='creating';
     const properties=customerCreateProperties(p);
     const created=await hub('/crm/v3/objects/contacts','POST',{properties});
     if(!created.id)throw new SyncError('hubspot_response_unknown');
     id=String(created.id);
    }
    await conn`update private.irbi_hubspot_entity_links set crm_id=${id},phase='linked' where source_kind='customer' and source_id=${p.id}`;
    phase='linked';
   }
   await hub('/crm/v3/objects/contacts/'+id,'PATCH',{properties:{external_customer_id:p.id}});
   await conn`update private.irbi_hubspot_entity_links set crm_id=${id},phase='synced',last_error=null,source_updated_at=${p.source_version}::text::timestamptz
    where source_kind='customer' and source_id=${p.id}`;
   synced++;
  }catch(err){
   const error=err instanceof SyncError?err.message:'internal_error';
   const needsReview=error.endsWith('_review');
   await conn`update private.irbi_hubspot_entity_links set phase=${needsReview?'review':phase==='creating'?'creating':phase==='linked'?'linked':'failed'},last_error=${error}
    where source_kind='customer' and source_id=${p.id}`;
   if(needsReview)review++;else failed++;
  }
 }
 const bookings=await conn`
  select b.id,b.status,b.updated_at,b.updated_at::text as source_version,b.service_type,b.scheduled_at,b.total,b.currency,c.crm_id as contact_id,m.crm_id,m.phase
  from public.bookings b join public.profiles p on p.id=b.customer_id
  join private.irbi_hubspot_entity_links c on c.source_kind='customer' and c.source_id=b.customer_id and c.phase='synced'
  left join private.irbi_hubspot_entity_links m on m.source_kind='booking' and m.source_id=b.id
  where p.role='customer' and coalesce(p.full_name,'') not ilike 'IRBI QA%'
  and coalesce(m.phase,'pending')<>'review' and (m.source_updated_at is null or m.source_updated_at<b.updated_at)
  and (m.last_attempt_at is null or m.last_attempt_at<now()-interval '5 minutes')
  order by b.updated_at limit 2`;
 for(const b of bookings){
  let phase=b.phase??'pending';
  await conn`insert into private.irbi_hubspot_entity_links(source_kind,source_id,attempts,last_attempt_at)
   values('booking',${b.id},1,now()) on conflict(source_kind,source_id) do update set attempts=irbi_hubspot_entity_links.attempts+1,last_attempt_at=now()`;
  try{
   const stage=stageFor(b.status);
   if(!stage)throw new SyncError('booking_status_review');
   const properties={external_booking_id:b.id,dealname:'IRBI — '+(b.service_type??'Прибирання')+' — '+b.id.slice(0,8),
    pipeline:'default',dealstage:stage,...(String(b.currency).trim()==='UAH'?{amount:String(b.total),deal_currency_code:'UAH'}:{}),
    description:'ID IRBI: '+b.id+'; статус: '+b.status+'; дата: '+new Date(b.scheduled_at).toISOString()+'; сума замовлення: '+b.total+' '+String(b.currency).trim()+'. Оплата цим статусом не підтверджується.'};
   let id=b.crm_id;
   if(!id){
    const found=await hub('/crm/v3/objects/deals/search','POST',{filterGroups:[{filters:[{propertyName:'external_booking_id',operator:'EQ',value:b.id}]}],limit:2});
    if(found.total>1)throw new SyncError('multiple_deals_review');
    if(found.results?.[0])id=String(found.results[0].id);
    else{
     if(phase==='creating')throw new SyncError('ambiguous_create_review');
     await conn`update private.irbi_hubspot_entity_links set phase='creating' where source_kind='booking' and source_id=${b.id}`;
     phase='creating';
     const created=await hub('/crm/v3/objects/deals','POST',{properties});
     if(!created.id)throw new SyncError('hubspot_response_unknown');
     id=String(created.id);
    }
    await conn`update private.irbi_hubspot_entity_links set crm_id=${id},phase='linked' where source_kind='booking' and source_id=${b.id}`;
    phase='linked';
   }
   await hub('/crm/v3/objects/deals/'+id,'PATCH',{properties});
   await hub('/crm/objects/2026-09/deal/'+id+'/associations/default/contact/'+b.contact_id,'PUT');
   await conn`update private.irbi_hubspot_entity_links set crm_id=${id},phase='synced',last_error=null,source_updated_at=${b.source_version}::text::timestamptz
    where source_kind='booking' and source_id=${b.id}`;
   synced++;
  }catch(err){
   const error=err instanceof SyncError?err.message:'internal_error';
   const needsReview=error.endsWith('_review');
   await conn`update private.irbi_hubspot_entity_links set phase=${needsReview?'review':phase==='creating'?'creating':phase==='linked'?'linked':'failed'},last_error=${error}
    where source_kind='booking' and source_id=${b.id}`;
   if(needsReview)review++;else failed++;
  }
 }
 return {processed:customers.length+bookings.length,synced,failed,review};
}

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply(405,{error:"method_not_allowed"});
 const supplied=req.headers.get("authorization")?.replace(/^Bearer /,"")??"";
 if(!/^[a-f0-9-]{72}$/.test(supplied))return reply(401,{error:"unauthorized"});
 let conn:any;
 let locked=false;
 try{
  conn=await sql.reserve();
  const auth=await conn`select exists(select 1 from vault.decrypted_secrets where name='irbi_hubspot_worker_token' and decrypted_secret=${supplied}) as ok`;
  if(!auth[0]?.ok)return reply(401,{error:"unauthorized"});
  const body=await req.json().catch(()=>({}));
  if(body.action==="check"){
   await hub("/crm/v3/objects/contacts/search","POST",{filterGroups:[{filters:[{propertyName:"external_lead_id",operator:"EQ",value:"00000000-0000-4000-8000-000000000000"}]}],limit:1});
   await hub("/crm/v3/objects/deals/search","POST",{filterGroups:[{filters:[{propertyName:"external_booking_id",operator:"EQ",value:"00000000-0000-4000-8000-000000000000"}]}],limit:1});
   return reply(200,{ok:true,hubspot_contacts_read:true,hubspot_deals_read:true,mode:"prelaunch_customers_bookings",writes_performed:0});
  }
  if(body.action==="self_test"){
    const cases=[stageFor('pending')==='appointmentscheduled',stageFor('completed')==='closedwon',stageFor('cancelled')==='closedlost',stageFor('bad')===undefined,normalizePhone('067 123 45 67')==='+380671234567',normalizePhone('bad')===null];
    return reply(cases.every(Boolean)?200:500,{ok:cases.every(Boolean),checks:cases.length,writes_performed:0});
  }
  const lock=await conn`select pg_try_advisory_lock(149480701,1701) as ok`;
  if(!lock[0]?.ok)return reply(200,{ok:true,busy:true});
  locked=true;
  await conn`update private.irbi_crm_sync_health set last_started_at=now() where singleton=true`;
  const leads=await conn`
    select l.id,l.contact,l.full_name,l.crm_contact_id,s.phase,s.contact_id
    from public.prelaunch_leads l
    left join private.irbi_hubspot_sync_state s on s.lead_id=l.id
    where l.privacy_notice_accepted=true and l.sync_status<>'synced'
    and coalesce(s.phase,'pending') not in ('review','synced')
    and (s.last_attempt_at is null or s.last_attempt_at < now()-interval '5 minutes')
    order by l.created_at limit 3`;
  let synced=0,failed=0,review=0;
  for(const lead of leads){
   await conn`insert into private.irbi_hubspot_sync_state(lead_id,attempts,last_attempt_at)
     values(${lead.id},1,now()) on conflict(lead_id) do update set attempts=irbi_hubspot_sync_state.attempts+1,last_attempt_at=now(),updated_at=now()`;
   let phase=lead.phase??"pending";
   try{
    let contactId=lead.crm_contact_id??lead.contact_id;
    if(!contactId){
     const prior=await conn`select crm_contact_id from public.prelaunch_leads
       where id<>${lead.id} and crm_contact_id is not null and sync_status='synced'
       and lower(btrim(contact))=lower(btrim(${lead.contact}))
       order by synced_at desc limit 1`;
     if(prior[0]?.crm_contact_id)contactId=prior[0].crm_contact_id;
    }
    if(!contactId){
     let matched=await find("external_lead_id",lead.id);
     const contact=String(lead.contact).trim();
     const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)?contact.toLowerCase():null;
     const rawPhone=contact.replace(/[^0-9+]/g,"");
     const phone=!email && /^\+?[0-9]{9,15}$/.test(rawPhone)?(rawPhone.startsWith("0")&&rawPhone.length===10?"+38"+rawPhone:rawPhone):null;
     if(!email&&!phone)throw new SyncError("invalid_contact_review");
     if(!matched&&email)matched=await find("email",email);
     if(!matched&&phone)matched=await find("phone",phone);
     if(!matched&&phone&&phone!==contact)matched=await find("phone",contact);
     if(matched){contactId=String(matched.id);}
     else{
      if(phase==="creating")throw new SyncError("ambiguous_create_review");
      await conn`update private.irbi_hubspot_sync_state set phase='creating',updated_at=now() where lead_id=${lead.id}`;
      phase="creating";
      const properties:Record<string,string>={firstname:lead.full_name,external_lead_id:lead.id};
      if(email)properties.email=email;
      if(phone)properties.phone=phone;
      const created=await hub("/crm/v3/objects/contacts","POST",{properties});
      if(!created.id)throw new SyncError("hubspot_response_unknown");
      contactId=String(created.id);
     }
    }
    await conn`update private.irbi_hubspot_sync_state set phase='linked',contact_id=${contactId},last_error=null,updated_at=now() where lead_id=${lead.id}`;
    phase="linked";
    await conn`update public.prelaunch_leads set crm_contact_id=${contactId},sync_status='synced',synced_at=now() where id=${lead.id}`;
    await conn`update private.irbi_hubspot_sync_state set phase='synced',last_error=null,updated_at=now() where lead_id=${lead.id}`;
    synced++;
   }catch(err){
    const error=err instanceof SyncError?err.message:"internal_error";
    const needsReview=error.endsWith("_review");
    const next=needsReview?"review":phase==="creating"?"creating":phase==="linked"?"linked":"failed";
    await conn`update private.irbi_hubspot_sync_state set phase=${next},last_error=${error},updated_at=now() where lead_id=${lead.id}`;
    await conn`update public.prelaunch_leads set sync_status='failed' where id=${lead.id}`;
    if(needsReview)review++; else failed++;
   }
  }
  const entities=await syncEntities(conn);
  await conn`update private.irbi_crm_sync_health set last_finished_at=now(),
   last_success_at=case when ${failed+entities.failed+review+entities.review} = 0 then now() else last_success_at end,
   failures=${failed+entities.failed+review+entities.review},last_error=${failed+entities.failed+review+entities.review>0?'record_errors':null} where singleton=true`;
  return reply(200,{ok:failed+entities.failed===0&&review+entities.review===0,prelaunch:{processed:leads.length,synced,failed,review},entities});
 }catch(err){
  if(locked&&conn)try{await conn`update private.irbi_crm_sync_health set last_finished_at=now(),failures=failures+1,last_error='worker_error' where singleton=true`;}catch{}
  console.error("irbi_hubspot_sync",err instanceof SyncError?err.message:"internal_error");
  return reply(503,{error:err instanceof SyncError?err.message:"internal_error"});
 }finally{
  if(conn){if(locked)try{await conn`select pg_advisory_unlock(149480701,1701)`;}catch{} conn.release();}
 }
});
