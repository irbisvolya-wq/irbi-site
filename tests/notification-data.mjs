import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const moduleUrl=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const network=moduleUrl(fs.readFileSync('reliable-network.js','utf8'));
const {loadNotificationSnapshot}=await import(moduleUrl(fs.readFileSync('notification-data.js','utf8').replace("'/reliable-network.js?v=20261219-2'",JSON.stringify(network))));
function fixture({rows=Array.from({length:250},(_,i)=>({id:'n'+i,read_at:i<100?'read':null})),count=150,pageError=null,countError=null,duplicate=false}={}){
 const calls=[];const db={from(table){const q={select(columns,options){this.head=options?.head;return this;},eq(key,user){calls.push({table,key,user,head:this.head});return this;},is:async()=>({count,error:countError}),order(){return this;},range:async(start,end)=>({data:duplicate?[{id:'same'},{id:'same'}]:rows.slice(start,end+1),error:pageError})};return q;}};
 return {db,calls};
}
test('unread count includes records beyond the first hundred; older pages remain available',async()=>{
 const f=fixture();const first=await loadNotificationSnapshot(f.db,'customer',100);assert.equal(first.unreadCount,150);assert.equal(first.data.length,100);assert.equal(first.hasMore,true);
 const more=await loadNotificationSnapshot(f.db,'customer',300);assert.equal(more.data.length,250);assert.equal(more.hasMore,false);
 assert.ok(f.calls.every(c=>c.key==='user_id'&&c.user==='customer'));
});
test('unknown count, page errors and duplicate page rows cannot produce a misleading snapshot',async()=>{
 for(const options of [{count:null},{countError:Error('count failed')},{pageError:Error('page failed')},{duplicate:true}]){
  const f=fixture(options);await assert.rejects(loadNotificationSnapshot(f.db,'customer'));
 }
});
test('invalid user and page bounds are rejected without querying',async()=>{
 const f=fixture();await assert.rejects(loadNotificationSnapshot(f.db,'',100));await assert.rejects(loadNotificationSnapshot(f.db,'customer',10001));assert.equal(f.calls.length,0);
});
