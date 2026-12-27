const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('booking-amendments.js','utf8').replace(/^import[^\n]*\n/gm,'').replace(/export /g,'');
function fixture(rpc=async()=>({data:'saved'}),refresh=async()=>{}){
 const nodes=[],calls=[],values=new Map();let valid=true,serial=0;
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={};this.value='';this.checked=false;this.disabled=false;nodes.push(this);}
  append(...children){this.children.push(...children);}replaceChildren(...children){this.children=children;}setAttribute(){}addEventListener(name,fn){this.listeners[name]=fn;}reportValidity(){return true;}
 }
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const db={rpc:async(...args)=>{calls.push(args);return rpc(...args);}};
 const ctx=vm.createContext({document:{createElement:t=>new Node(t)},withTimeout:p=>p,crypto:{randomUUID:()=>`request-${++serial}`},Date,Intl,Number,Object,Set,JSON,globalThis:{localStorage:storage}});
 vm.runInContext(source,ctx);
 return {ctx,nodes,calls,values,storage,db,logout:()=>valid=false,writer:(user='customer')=>ctx.createAmendmentWriter({db,userId:user,bookingId:'booking',storage,isCurrent:()=>valid}),mount:(role='customer')=>ctx.mountBookingAmendments({db,booking:{id:'booking',status:'in_progress'},role,userId:role,block:new Node('div'),storage,refresh,isCurrent:()=>valid}),find:text=>nodes.find(n=>n.textContent===text)};
}
const offer={id:'offer-1',revision:1,previous_total:1200,previous_duration:120,previous_scope:'Rooms and kitchen',new_total:1500,new_duration:150,new_scope:'Rooms, kitchen and oven',reason:'Additional oven cleaning',created_at:'2026-12-27T10:00:00Z',expires_at:'2099-12-27T10:00:00Z',state:'offered',stale:false};
const snapshot={offers:[offer],reports:[],status:'in_progress',updated_at:'2026-12-27T12:00:00.123456Z',total:1200,duration_minutes:120,scope:'Rooms and kitchen'};
const proposal={p_booking:'booking',p_expected_updated_at:snapshot.updated_at,p_total:1500,p_duration:150,p_scope:offer.new_scope,p_reason:offer.reason};
test('lost response and reload reuse receipt; changed terms cannot replace an unknown write',async()=>{
 let n=0;const f=fixture(async()=>{if(++n===1)throw Error('offline');return {data:'offer-1'};});
 await assert.rejects(f.writer().write('proposal',proposal));
 await assert.rejects(f.writer().write('proposal',{...proposal,p_total:1600}),/attempt_pending/);
 await f.writer().write('proposal',proposal);
 assert.equal(JSON.stringify(f.calls[0]),JSON.stringify(f.calls[1]));assert.equal(f.values.size,0);
});
test('decision retry cannot accept a replacement or switch from accept to reject',async()=>{
 const f=fixture(async()=>{throw Error('offline');});const payload={p_amendment:'offer-1',p_decision:'accepted'};
 await assert.rejects(f.writer().write('decision',payload));
 await assert.rejects(f.writer().write('decision',{...payload,p_amendment:'offer-2'}),/attempt_pending/);
 await assert.rejects(f.writer().write('decision',{...payload,p_decision:'declined'}),/attempt_pending/);
 assert.equal(f.calls.length,1);
});
test('storage errors, damaged receipts and signed-out sessions prevent writes',async()=>{
 const f=fixture();f.storage.setItem=()=>{throw Error('denied');};await assert.rejects(f.writer().write('proposal',proposal),/storage_unavailable/);assert.equal(f.calls.length,0);
 const corrupt=fixture();corrupt.values.set('irbi:amendment:customer:booking:proposal','broken');await assert.rejects(corrupt.writer().write('proposal',proposal),/storage_unavailable/);
 const out=fixture();out.logout();await assert.rejects(out.writer().write('proposal',proposal),/session_changed/);assert.equal(out.calls.length,0);
});
test('confirmed rejection clears receipt; known network response without data retains it',async()=>{
 const f=fixture(async()=>({error:{message:'booking_changed'}}));await assert.rejects(f.writer().write('proposal',proposal));assert.equal(f.values.size,0);
 const uncertain=fixture(async()=>({}));await assert.rejects(uncertain.writer().write('proposal',proposal),/unconfirmed_write/);assert.equal(uncertain.values.size,1);
});
test('rapid double click issues one write, with separate user receipts',async()=>{
 let done;const f=fixture(()=>new Promise(r=>done=r));const w=f.writer(),p=w.write('proposal',proposal);
 await assert.rejects(w.write('proposal',proposal),/attempt_pending/);assert.equal(f.calls.length,1);assert.equal(f.writer('other').pending('proposal'),null);
 done({data:'offer'});await p;
});
test('offered, expired, stale and closed states cannot be confused with accepted history',()=>{
 const f=fixture(),state=f.ctx.amendmentState;
 assert.equal(state(offer,'in_progress'),'offered');assert.equal(state({...offer,stale:true},'in_progress'),'stale');
 assert.equal(state({...offer,expires_at:'2020-01-01'},'in_progress'),'expired');assert.equal(state(offer,'completed'),'closed');
 assert.equal(state({...offer,state:'accepted',stale:true},'completed'),'accepted');assert.equal(state({...offer,expires_at:'bad'},'in_progress'),'unavailable');
});
test('customer must check consent; cleaner has reporting without proposal or decision powers',async()=>{
 const f=fixture(async method=>method==='irbi_booking_amendments'?{data:snapshot}:{data:'booking'});await f.mount().load();
 const accept=f.find('Підтвердити нові умови');await accept.onclick();assert.equal(f.calls.length,1);
 f.nodes.find(n=>n.type==='checkbox').checked=true;await accept.onclick();assert.equal(f.calls[1][0],'irbi_decide_booking_amendment');assert.equal(f.calls[1][1].p_amendment,'offer-1');
 const cleaner=fixture(async()=>({data:snapshot}));await cleaner.mount('cleaner').load();assert.ok(cleaner.find('Передати координатору'));assert.equal(cleaner.find('Надіслати клієнту на погодження'),undefined);assert.equal(cleaner.find('Підтвердити нові умови'),undefined);
});
test('staff proposal uses fresh server version, full total and full scope; refresh failure preserves success',async()=>{
 const f=fixture(async method=>method==='irbi_booking_amendments'?{data:snapshot}:{data:'offer'},async()=>{throw Error('refresh failed');});await f.mount('dispatcher').load();
 const form=f.nodes.find(n=>n.tag==='form'&&n.children.some(c=>c.textContent==='Запропонувати нові умови'));
 const inputs=form.children.flatMap(n=>n.children).filter(n=>['input','textarea'].includes(n.tag));
 inputs[0].value='1500';inputs[1].value='150';inputs[2].value=offer.new_scope;inputs[3].value=offer.reason;
 await form.onsubmit({preventDefault(){}});const args=f.calls.find(c=>c[0]==='irbi_propose_booking_amendment')[1];
 assert.equal(args.p_expected_updated_at,snapshot.updated_at);assert.equal(args.p_total,1500);assert.equal(args.p_scope,offer.new_scope);
});
test('late responses after sign-out are discarded and failed reads provide no decision buttons',async()=>{
 let done;const f=fixture(()=>new Promise(r=>done=r));const mounted=f.mount(),p=mounted.load();f.logout();done({data:snapshot});await p;assert.equal(f.find('Підтвердити нові умови'),undefined);
 const bad=fixture(async()=>({error:{message:'booking_forbidden'}}));await bad.mount().load();assert.equal(bad.find('Підтвердити нові умови'),undefined);
});
test('a confirmed decision stays confirmed when both cabinet refresh and subsequent read fail',async()=>{
 let reads=0;const f=fixture(async method=>{if(method==='irbi_booking_amendments'){if(++reads>1)throw Error('offline');return {data:snapshot};}return {data:'booking'};},async()=>{throw Error('offline');});
 await f.mount().load();f.nodes.find(n=>n.type==='checkbox').checked=true;await f.find('Підтвердити нові умови').onclick();
 const status=f.nodes.find(n=>n.tag==='p'&&n.textContent?.includes('Не вдалося оновити умови'));
 assert.match(status.textContent,/Рішення збережено/);assert.doesNotMatch(status.textContent,/Відповідь не підтверджена/);
 assert.equal(f.calls.filter(c=>c[0]==='irbi_decide_booking_amendment').length,1);
});
test('expired or superseded proposals have no acceptance controls; uncertain decision offers durable recovery',async()=>{
 for(const o of [{...offer,expires_at:'2020-01-01'},{...offer,state:'superseded'},{...offer,stale:true}]){
  const f=fixture(async()=>({data:{...snapshot,offers:[o]}}));await f.mount().load();assert.equal(f.find('Підтвердити нові умови'),undefined);
 }
 const f=fixture(async method=>method==='irbi_booking_amendments'?{data:snapshot}:Promise.reject(Error('offline')));
 await assert.rejects(f.writer().write('decision',{p_amendment:offer.id,p_decision:'accepted'}));await f.mount().load();
 assert.ok(f.find('Повторити незавершену дію'));assert.equal(f.find('Підтвердити нові умови'),undefined);
});
