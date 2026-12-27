import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {readOrderTarget,notificationOrderLink}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('order-navigation.js','utf8')).toString('base64'));
const id='12345678-1234-4abc-8def-123456789012';
test('new and legacy links identify the same canonical order',()=>{
 assert.deepEqual(readOrderTarget({search:'?order='+id.toUpperCase()+'&view=amendments'}),{id,view:'amendments',invalid:false});
 assert.deepEqual(readOrderTarget({hash:'#order-'+id}),{id,view:null,invalid:false});
 assert.deepEqual(readOrderTarget({search:'?order='+id+'&view=messages'}),{id,view:'messages',invalid:false});
 assert.deepEqual(readOrderTarget({}),{id:null,view:null,invalid:false});
});
test('invalid or ambiguous links never select a different order or external destination',()=>{
 for(const search of ['?order=','?order=not-a-uuid','?order=https://other.example','?order='+id+'&order='+id])assert.equal(readOrderTarget({search}).invalid,true);
 assert.equal(readOrderTarget({search:'?order=bad',hash:'#order-'+id}).invalid,true);
 assert.equal(readOrderTarget({search:'?order='+id+'&view=https://other.example'}).view,null);
 assert.equal(notificationOrderLink({booking_id:'javascript:bad'}),null);
});
test('amendment and message notifications use complete local links rather than missing-page anchors',()=>{
 for(const event_type of ['booking_amendment','booking_amendment_decision'])assert.equal(notificationOrderLink({booking_id:id,event_type}).href,'/portal.html?order='+id+'&view=amendments');
 assert.equal(notificationOrderLink({booking_id:id,event_type:'booking_message'}).href,'/portal.html?order='+id+'&view=messages');
 assert.equal(notificationOrderLink({booking_id:id,event_type:'booking_status'}).href,'/portal.html?order='+id);
 assert.equal(notificationOrderLink({}),null);
});
