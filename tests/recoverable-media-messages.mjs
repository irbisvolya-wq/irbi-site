import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const asModule=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const networkUrl=asModule(fs.readFileSync('reliable-network.js','utf8'));
const load=name=>import(asModule(fs.readFileSync(name,'utf8').replace('"/reliable-network.js?v=20261219-2"',JSON.stringify(networkUrl))));
const {savePhotoOnce,readPhotoAttempt}=await load('recoverable-photo.js');
const {sendMessageOnce,readMessageDraft,saveMessageDraft}=await load('recoverable-message.js');
const {withTimeout}=await import(networkUrl);
const {quotePrice,applyPriceCatalog}=await load('pricing.js');
applyPriceCatalog(JSON.parse(fs.readFileSync('tests/price-catalog.json','utf8')));
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};};
const image={name:'test.jpg',type:'image/jpeg',size:123,lastModified:456};
function photoFixture(){
 let fileExists=false,registered=false,uploads=0,registers=0,loseResponse=false;
 const paths=[];
 const db={rpc:async(name,args)=>{assert.equal(name,'irbi_register_photo_once');paths.push(args.p_path);if(!fileExists)return {error:{message:'file_not_uploaded'}};registers++;registered=true;if(loseResponse){loseResponse=false;throw Error('offline');}return {data:'photo-id'};},storage:{from:bucket=>{assert.equal(bucket,'irbi-job-photos');return {upload:async(path,file,options)=>{assert.equal(options.upsert,false);assert.equal(file,image);uploads++;fileExists=true;return {error:null};}};}}};
 return {db,paths,get uploads(){return uploads;},get registered(){return registered;},get registers(){return registers;},lose(){loseResponse=true;}};
}
test('photo lost response and reload reconcile one stored file and the original path',async()=>{
 const f=photoFixture(),s=storage();f.lose();await assert.rejects(savePhotoOnce(f.db,'cleaner','booking',image,'before','test',s),/offline/);
 assert.equal(f.registered,true);assert.equal(f.uploads,1);assert.ok(readPhotoAttempt('cleaner','booking',s));
 assert.equal(await savePhotoOnce(f.db,'cleaner','booking',undefined,'after','edited',s),'photo-id');
 assert.equal(f.uploads,1);assert.equal(new Set(f.paths).size,1);assert.equal(readPhotoAttempt('cleaner','booking',s),null);
});
test('photo recovery requests the original file when upload never completed',async()=>{
 const f=photoFixture(),s=storage();f.db.storage.from=()=>({upload:async()=>{throw Error('offline');}});
 await assert.rejects(savePhotoOnce(f.db,'cleaner','booking',image,'before','test',s),/offline/);
 await assert.rejects(savePhotoOnce(f.db,'cleaner','booking',undefined,'before','test',s),/photo_reselect_required/);
 await assert.rejects(savePhotoOnce(f.db,'cleaner','booking',{...image,size:999},'before','test',s),/photo_reselect_required/);
});
test('photo storage failure and invalid files cannot cause an upload or registration',async()=>{
 const f=photoFixture();const blocked={getItem:()=>null,setItem:()=>{throw Error('blocked');}};
 await assert.rejects(savePhotoOnce(f.db,'u','b',image,'before','',blocked),/blocked/);
 await assert.rejects(savePhotoOnce(f.db,'u','b',{...image,type:'application/pdf'},'before','',storage()),/invalid_photo/);
 assert.equal(f.paths.length,0);assert.equal(f.uploads,0);
});
test('message lost response reuses ID; changed text cannot become another message',async()=>{
 const s=storage(),calls=[];let lose=true;
 const db={auth:{getUser:async()=>({data:{user:{id:'customer'}}})},rpc:async(name,args)=>{calls.push({name,args});if(lose){lose=false;throw Error('offline');}return {data:'message-id'};}};
 saveMessageDraft('customer','booking','My text',s);
 await assert.rejects(sendMessageOnce(db,'booking','My text',s),/offline/);
 assert.equal(readMessageDraft('customer','booking',s),'My text');
 await assert.rejects(sendMessageOnce(db,'booking','Changed text',s),/message_pending_changed/);
 assert.equal(calls.length,1);
 assert.equal(await sendMessageOnce(db,'booking','My text',s),'message-id');
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].name,'irbi_send_booking_message_once');assert.equal(readMessageDraft('customer','booking',s),'');
});
test('message receipt persistence is required before the write; users have separate drafts',async()=>{
 let writes=0;const db={auth:{getUser:async()=>({data:{user:{id:'one'}}})},rpc:async()=>{writes++;return {data:'id'};}};
 await assert.rejects(sendMessageOnce(db,'b','text',{getItem:()=>null,setItem:()=>{throw Error('blocked');}}),/blocked/);assert.equal(writes,0);
 const s=storage();saveMessageDraft('one','b','private one',s);assert.equal(readMessageDraft('two','b',s),'');
});
test('request timeout releases caller while a later completion is ignored',async()=>{
 let complete;const pending=new Promise(resolve=>complete=resolve);
 await assert.rejects(withTimeout(pending,5),/request_timeout/);complete({data:'late'});
 assert.deepEqual(await withTimeout(Promise.resolve({data:'ok'}),100),{data:'ok'});
});
test('shared preliminary prices preserve included balcony and individual quotes',()=>{
 assert.equal(quotePrice('regular',2,{}),1500);
 assert.equal(quotePrice('regular',2,{balcony:true,fridge:true,oven:true,cabinets:true}),2650);
 assert.equal(quotePrice('move',2,{balcony:true}),3700);
 assert.equal(quotePrice('repair',4,{oven:true}),null);
 assert.equal(quotePrice('unknown',2),null);
});
