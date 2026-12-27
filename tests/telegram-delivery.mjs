import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {coordinatorText,classifyTelegram,deliverTelegram}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('supabase/functions/irbi-telegram-send/delivery.js','utf8')).toString('base64'));
const id='12345678-1234-1234-1234-123456789012',token='12345:abcdefghijklmnopqrstuv',chatId='-100123456789';
test('coordinator messages include only event and authorized link, never contact/address/access text',()=>{
 const text=coordinatorText({event:'change_report',booking_id:id,phone:'+380111111111',address:'PRIVATE ADDRESS',body:'PRIVATE COMMENT',intercom:'1234'});
 assert.match(text,/view=amendments/);assert.doesNotMatch(text,/PRIVATE|380111111111|intercom/);
 assert.equal(coordinatorText({event:'lead_received',booking_id:'malicious?target'}),'IRBI · Нове попереднє звернення\nhttps://irbicleaning.com/leads.html');
 assert.throws(()=>coordinatorText({event:'arbitrary',booking_id:id}));assert.throws(()=>coordinatorText({event:'change_report',booking_id:'bad'}));
});
test('only explicit Telegram acceptance is sent; ambiguous results never get automatic retry',()=>{
 assert.deepEqual(classifyTelegram(200,{ok:true,result:{message_id:42}}),{state:'sent',messageId:'42'});
 assert.equal(classifyTelegram(200,{ok:true}).state,'uncertain');assert.equal(classifyTelegram(500,{ok:false}).state,'uncertain');
 assert.deepEqual(classifyTelegram(429,{ok:false,parameters:{retry_after:30}}),{state:'pending',retryAfter:30,error:'telegram_rate_limited'});
 assert.equal(classifyTelegram(403,{ok:false}).state,'failed');assert.equal(classifyTelegram(429,{ok:false}).state,'uncertain');
});
test('bad configuration and unknown payload cannot make a network request',async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error();};
 assert.equal((await deliverTelegram({token:'bad',chatId,payload:{event:'lead_received'},fetcher})).state,'failed');
 assert.equal((await deliverTelegram({token,chatId:'@username',payload:{event:'lead_received'},fetcher})).state,'failed');
 assert.equal((await deliverTelegram({token,chatId,payload:{event:'unknown'},fetcher})).state,'failed');assert.equal(calls,0);
});
test('network loss and malformed provider response are uncertain, with no provider details leaked',async()=>{
 const args={token,chatId,payload:{event:'change_report',booking_id:id}};
 const failed=await deliverTelegram({...args,fetcher:async()=>{throw Error('SECRET TOKEN '+token);}});assert.deepEqual(failed,{state:'uncertain',error:'telegram_network_unknown'});
 const malformed=await deliverTelegram({...args,fetcher:async()=>({status:200,json:async()=>{throw Error('bad JSON');}})});assert.equal(malformed.state,'uncertain');
});
test('requests target fixed Telegram endpoint, use plain text and disable previews',async()=>{
 let sent;const result=await deliverTelegram({token,chatId,payload:{event:'booking_received',booking_id:id},fetcher:async(url,options)=>{sent={url,options};return {status:200,json:async()=>({ok:true,result:{message_id:7}})};}});
 assert.equal(result.state,'sent');assert.equal(sent.url,'https://api.telegram.org/bot'+token+'/sendMessage');
 const body=JSON.parse(sent.options.body);assert.equal(body.chat_id,chatId);assert.deepEqual(body.link_preview_options,{is_disabled:true});assert.equal(body.parse_mode,undefined);
});
