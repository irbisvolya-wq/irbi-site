const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function fixture(){
 const elements={};class Node{constructor(){this.children=[];this.style={};this.textContent='';this.hidden=false;this.classList={add:()=>this.hidden=true,remove:()=>this.hidden=false};}append(...nodes){this.children.push(...nodes);}replaceChildren(){this.children=[];}remove(){}after(){}addEventListener(){}}
 const $=s=>elements[s]??=new Node();const pending=[];let user={id:'customer-a'},write=async()=>({error:null}),writes=0;
 const db={auth:{getUser:async()=>({data:{user}})},from:table=>{
  if(table==='profiles')return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{role:'customer'}})})})};
  return {select:()=>({eq:()=>({order:()=>({limit:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))})})}),update:()=>{writes++;const query={eq:()=>query,is:()=>query,select:()=>write()};return query;}};
 }};
 const ctx=vm.createContext({loadNotificationSnapshot:async(db,user)=>{const r=await db.from("irbi_notifications").select().eq("user_id",user).order().limit();if(r.error)throw r.error;return {data:r.data,unreadCount:(r.data||[]).filter(n=>!n.read_at).length,hasMore:false};},createClient:()=>db,document:{querySelector:$,createElement:()=>new Node()},Date,URLSearchParams,CSS:{escape:s=>s}});
 let source=fs.readFileSync('notifications.js','utf8').replace(/^import[^\n]+\n/gm,'');source=source.slice(0,source.indexOf('$("#refreshNotifications")'));
 vm.runInContext(fs.readFileSync('order-navigation.js','utf8').replace(/export /g,'')+'\n'+source,ctx);
 return {$,pending,run:()=>ctx.refresh(),logout:()=>user=null,setWrite:fn=>write=fn,writes:()=>writes,button:()=>$('#notificationRows').children[0].children.find(n=>n.textContent==='Прочитано')};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const notification={id:'n1',title:'Запит',body:'Отримано',created_at:'2026-11-19',read_at:null};
async function loaded(row=notification){const f=fixture(),p=f.run();await tick();f.pending[0].resolve({data:[row]});await p;return f;}
test('logout clears notifications and stale response cannot restore them',async()=>{
 const f=fixture(),old=f.run();await tick();f.logout();await f.run();f.pending[0].resolve({data:[notification]});await old;
 assert.equal(f.$('#customerInbox').hidden,true);assert.equal(f.$('#notificationRows').children.length,0);assert.equal(f.$('#unreadCount').textContent,'');
});
test('network failure restores read button and explains uncertain result',async()=>{
 const f=await loaded();f.setWrite(async()=>{throw Error('offline');});const b=f.button();await b.onclick();assert.equal(b.disabled,false);assert.match(f.$('#notificationStatus').textContent,/перевірте статус/);
});
test('duplicate read clicks issue one update and recover after database error',async()=>{
 const f=await loaded();let resolve;f.setWrite(()=>new Promise(r=>resolve=r));const b=f.button(),p=b.onclick();await b.onclick();assert.equal(f.writes(),1);resolve({error:{message:'error'}});await p;assert.equal(b.disabled,false);
});
test('already-read notification refreshes list rather than reporting false failure',async()=>{
 const f=await loaded();f.setWrite(async()=>({data:[],error:null}));const p=f.button().onclick();await tick();f.pending[1].resolve({data:[{...notification,read_at:'2026-11-19'}]});await p;assert.equal(f.button(),undefined);assert.equal(f.$('#unreadCount').textContent,'');
});
test('an amendment notification renders a full route to the correct order and agreement section',async()=>{
 const id='12345678-1234-4abc-8def-123456789012';
 const f=await loaded({...notification,booking_id:id,event_type:'booking_amendment'});
 const link=f.$('#notificationRows').children[0].children.find(n=>n.href);
 assert.equal(link.href,'/portal.html?order='+id+'&view=amendments');assert.equal(link.textContent,'Переглянути зміни замовлення');
});

