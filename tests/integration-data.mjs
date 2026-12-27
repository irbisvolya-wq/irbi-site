import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {describeCrm,describeTelegram,loadIntegrationStatus}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('integration-data.js','utf8')).toString('base64'));
const now=new Date('2026-12-19T18:40:00Z');
const snapshot=()=>({crm:{last_success_at:'2026-12-19T18:35:00Z',has_error:false,failures:0},jobs:[{jobname:'irbi-hubspot-prelaunch-sync',active:true}],entities:[],leads:[],deliveries:[]});
test('recent successful CRM run does not claim email or Telegram delivery',()=>{
 const status=describeCrm(snapshot(),now);assert.equal(status.state,'ok');assert.match(status.text,/а не доставки/);
});
test('stale run, disabled job, explicit failure and review records need attention',()=>{
 for(const change of [s=>s.crm.last_success_at='2026-12-19T17:00:00Z',s=>s.jobs[0].active=false,s=>s.crm.failures=1,s=>s.entities.push({phase:'review',count:1}),s=>s.leads.push({sync_status:'failed',count:1})]){
  const s=snapshot();change(s);assert.equal(describeCrm(s,now).state,'attention');
 }
 const missing=snapshot();missing.crm=null;assert.equal(describeCrm(missing,now).state,'unknown');
});
test('customers, cleaners and dispatchers never request the administrative RPC',async()=>{
 for(const role of ['customer','cleaner','dispatcher']){
  let calls=0;const db={auth:{getUser:async()=>({data:{user:{id:'user'}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{role}})})})}),rpc:()=>{calls++;}};
  await assert.rejects(loadIntegrationStatus(db),/admin_required/);assert.equal(calls,0);
 }
});
test('administrative query errors remain errors instead of a healthy zero snapshot',async()=>{
 const db={auth:{getUser:async()=>({data:{user:{id:'admin'}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{role:'admin'}})})})}),rpc:async()=>({error:Error('offline')})};
 await assert.rejects(loadIntegrationStatus(db),/offline/);
});
test('missing or disabled Telegram never appears ready because the queue is empty',()=>{
 assert.equal(describeTelegram(snapshot()).state,'unknown');
 assert.equal(describeTelegram({...snapshot(),telegram:{enabled:false}}).state,'disabled');
 const configured={...snapshot(),telegram:{enabled:true}};assert.equal(describeTelegram(configured).state,'attention');
 configured.jobs.push({jobname:'irbi-telegram-coordinator-send',active:true});assert.equal(describeTelegram(configured).state,'unknown');
 configured.deliveries.push({channel:'telegram',status:'sent',count:1});assert.equal(describeTelegram(configured).state,'ok');
 configured.deliveries.push({channel:'telegram',status:'uncertain',count:1});assert.equal(describeTelegram(configured).state,'attention');
});

