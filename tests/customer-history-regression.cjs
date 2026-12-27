const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let code=fs.readFileSync('customer.js','utf8').replace(/^import[^\n]*\n/gm,'').replace(/^const db=createClient[^\n]*\n/m,'');code=code.slice(0,code.indexOf('db.auth.onAuthStateChange'));
function setup(booking,rpc,fetchHistory){
 const nodes=[],selectors={};class Node{constructor(tag){this.tag=tag;this.children=[];this.style={};this.listeners={};this.classList={add(){},remove(){}};this.value='';this.disabled=false;nodes.push(this);}append(...c){this.children.push(...c);}replaceChildren(...c){this.children=c;}before(){}setAttribute(){}addEventListener(name,fn){this.listeners[name]=fn;}querySelector(){return nodes.find(n=>n.tag==='button'&&n.type==='submit');}}
 const $=selector=>selectors[selector]??=new Node(selector);
 const query={select(){return this;},eq(){return this;},order(){return this;},async limit(){return fetchHistory?fetchHistory():{data:[booking],error:null};}};
 const ctx=vm.createContext({mountBookingAmendments(){},document:{querySelector:$,createElement:t=>new Node(t),createTextNode:t=>t},db:{from:()=>query,rpc},loadCustomerHistoryPage:async(db,id)=>{const r=await db.from("bookings").select().eq("customer_id",id).order().limit();if(r.error)throw r.error;return {data:r.data,hasMore:false,cursor:null};},sendMessageOnce:async(db,id,body)=>{const r=await db.rpc("irbi_send_booking_message_once",{p_booking:id,p_body:body});if(r.error)throw r.error;return r.data;},readMessageDraft:()=>"",saveMessageDraft:()=>{},Intl,Date,Number,Object,Set,String,encodeURIComponent,confirm:()=>true,window:{location:{reload(){}}}});vm.runInContext(fs.readFileSync('workplace-copy.js','utf8').replace(/export /g,'')+'\n'+code,ctx);
 return {ctx,nodes,$,text:n=>typeof n==='string'?n:[n.textContent||'',...n.children.map(x=>typeof x==='string'?x:(x.textContent||''))].join(' ')};
}
const base={id:'test',service_type:'regular',scheduled_at:'2026-12-01T10:00:00Z',scheduled_end_at:'2026-12-01T12:00:00Z',duration_minutes:120,total:1500,frequency:'biweekly',created_at:'2026-11-18T10:00:00Z'};
(async()=>{let count=0;
for(const status of ['pending','confirmed','completed','cancelled']){const s=setup({...base,status},async()=>({error:null}));await s.ctx.loadHistory('customer');const text=s.nodes.map(s.text).join(' ');assert.ok(text.includes(['confirmed','completed'].includes(status)?'Погоджений початок':'Бажаний час'));assert.ok(text.includes('120 хв'));assert.ok(text.includes('Раз на 2 тижні'));assert.equal(text.includes('Планове завершення'),['confirmed','completed'].includes(status));count++;}
const money=setup(base);assert.equal(vm.runInContext('money(null)',money.ctx),'Не вказано');assert.ok(vm.runInContext('money(0)',money.ctx).startsWith('0'));count++;
for(const mode of ['throw','error','success']){const s=setup({...base,status:'pending'},async()=>{if(mode==='throw')throw Error('offline');return {error:mode==='error'?{message:'failed'}:null};});await s.ctx.loadHistory('customer');const input=s.nodes.find(n=>n.tag==='textarea'),form=s.nodes.find(n=>n.tag==='form'&&n.children.includes(input)),send=form.children.find(n=>n.tag==='button');input.value='My draft';await form.listeners.submit({preventDefault(){}});assert.equal(send.disabled,false);assert.equal(input.disabled,false);assert.equal(input.value,mode==='success'?'':'My draft');count++;}
for(const mode of ['throw','success']){const s=setup({...base,status:'pending'},async()=>{if(mode==='throw')throw Error('offline');return {error:null};});await s.ctx.loadHistory('customer');const cancel=s.nodes.find(n=>n.textContent==='Скасувати запит');await cancel.onclick();assert.equal(cancel.disabled,false);count++;}
for(const mode of ['throw','success']){const s=setup(base,async()=>{if(mode==='throw')throw Error('offline');return {error:null};});const button={disabled:false};s.$('#customerProfileName').value='Client';s.$('#customerProfilePhone').value='+380123456789';vm.runInContext('signedIn=true',s.ctx);await s.$('#customerProfileForm').listeners.submit({preventDefault(){},currentTarget:{querySelector:()=>button}});assert.equal(button.disabled,false);assert.ok(s.$('#customerProfileMessage').textContent.includes(mode==='success'?'оновлено':'Не вдалося'));count++;}
{
 let resolve;const pending=new Promise(r=>resolve=r);
 const s=setup({...base,status:'pending'},null,()=>pending);
 const loading=s.ctx.loadHistory('customer');s.ctx.hide();
 resolve({data:[{...base,status:'pending'}],error:null});await loading;
 assert.equal(s.$('#customerHistory').children.length,0);count++;
}
{
 let resolve,calls=0;const pending=new Promise(r=>resolve=r);
 const s=setup(base,null,()=>++calls===1?pending:Promise.resolve({data:[{...base,id:'newest',status:'confirmed'}],error:null}));
 const old=s.ctx.loadHistory('customer');await s.ctx.loadHistory('customer');
 resolve({data:[{...base,id:'obsolete',status:'pending'}],error:null});await old;
 assert.equal(s.$('#customerHistory').children[0].id,'order-newest');count++;
}
{
 let calls=0;const s=setup({...base,status:'pending'},null,async()=>++calls===1?{data:[{...base,status:'pending'}],error:null}:{error:{message:'offline'}});
 await s.ctx.loadHistory('customer');const first=s.$('#customerHistory').children[0];
 await s.ctx.loadHistory('customer',{append:true});assert.equal(s.$('#customerHistory').children[0],first);assert.match(s.$('#customerHistoryMessage').textContent,/поточний список збережено/);count++;
}
{
 const s=setup({...base,status:'pending'},null);const requests=[];
 s.ctx.loadCustomerHistoryPage=async(db,id,options)=>{requests.push({...options});return {data:[{...base,status:'pending'}],hasMore:true,cursor:{id:base.id,createdAt:base.created_at}};};
 s.$('#historySearch').value='Original';s.$('#historyStatus').value='pending';await s.ctx.loadHistory('customer');
 s.$('#historySearch').value='Edited';s.$('#historyStatus').value='completed';await s.ctx.loadHistory('customer',{append:true});
 assert.equal(requests[1].search,'Original');assert.equal(requests[1].status,'pending');count++;
}
console.log(`PASS: ${count} customer history, message, cancellation and profile scenarios`);
})().catch(e=>{console.error(e);process.exitCode=1;});

