const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('attention.js','utf8').replace(/^import[^\n]+\n/gm,'').replace(/\nrefresh\(\);\s*$/,'');
function fixture(role='admin',loader=async()=>({tasks:[],counts:{pending:0,unassigned:0,overdue:0,issues:0,change_reports:0,amendments:0}}),rpc=async()=>({data:"2026-12-27T12:00:00Z"})){
 const nodes={},listeners={},callbacks={},calls=[];let loads=0;
 const node=()=>({textContent:'',value:'all',children:[],hidden:false,classList:{add(){},remove(){}},replaceChildren(...v){this.children=v;},append(...v){this.children.push(...v);},addEventListener(n,f){this.listeners??={};this.listeners[n]=f;}});
 const $=s=>nodes[s]??=node();
 const db={async rpc(...args){calls.push(args);return rpc(...args);},auth:{async getUser(){return {data:{user:{id:'staff'}}};},onAuthStateChange(fn){callbacks.auth=fn;}},from(){const q={select(){return q;},eq(){return q;},async maybeSingle(){return {data:role===null?null:{role}};}};return q;}};
 const ctx=vm.createContext({withTimeout:p=>p,createClient:()=>db,loadAttentionQueue:async(...args)=>{loads++;return loader(...args);},document:{querySelector:$,createElement:node,addEventListener(n,f){listeners[n]=f;}},Date,URLSearchParams,Object,setInterval(){},setTimeout(){}});vm.runInContext(source,ctx);
 return {$,callbacks,ctx,calls,loads:()=>loads,refresh:()=>ctx.refresh()};
}
test('denied roles never load the operational queue',async()=>{for(const role of ['customer','cleaner',null]){const f=fixture(role);await f.refresh();assert.equal(f.loads(),0);assert.match(f.$('#status').textContent,/лише/);}});
test('queue failure clears counts and offers recovery instead of showing zero tasks',async()=>{const f=fixture('admin',async()=>{throw Error('offline');});await f.refresh();assert.equal(f.$('#pendingCount').textContent,'—');assert.match(f.$('#status').textContent,/невідома/);assert.equal(f.$('#tasks').children.length,0);});
test('sign-out invalidates a pending queue response',async()=>{let resolve;const pending=new Promise(r=>resolve=r),f=fixture('admin',()=>pending);const p=f.refresh();await new Promise(setImmediate);f.callbacks.auth();resolve({tasks:[],counts:{pending:9,unassigned:0,overdue:0,issues:0}});await p;assert.equal(f.$('#pendingCount').textContent,'—');assert.equal(f.$('#tasks').children.length,0);});
test('successful load shows counts and a confirmed empty-state message',async()=>{const f=fixture();await f.refresh();assert.equal(f.$('#pendingCount').textContent,0);assert.match(f.$('#tasks').children[0].textContent,/немає/);});

test('review double click sends one idempotent request and does not change booking terms',async()=>{
 let done;const f=fixture('admin',undefined,()=>new Promise(r=>done=r));await f.refresh();const button={disabled:false};
 const p=f.ctx.reviewReport({itemId:'report-1'},button);await f.ctx.reviewReport({itemId:'report-1'},button);
 assert.equal(f.calls.length,1);assert.equal(button.disabled,true);assert.equal(f.calls[0][0],'irbi_review_booking_report');
 assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0][1])),{p_report:'report-1'});
 done({data:'2026-12-27T12:00:00Z'});await p;assert.equal(button.disabled,false);assert.match(f.$('#actionStatus').textContent,/умови замовлення не змінювалися/);
});
test('uncertain report review permits retry of exactly the same report',async()=>{
 const f=fixture('admin',undefined,async()=>{throw Error('offline');});await f.refresh();const button={disabled:false},task={itemId:'report-1'};
 await f.ctx.reviewReport(task,button);assert.equal(button.disabled,false);assert.match(f.$('#actionStatus').textContent,/не підтверджено/);
 await f.ctx.reviewReport(task,button);assert.equal(JSON.stringify(f.calls[0]),JSON.stringify(f.calls[1]));
});
test('late review completion after sign-out does not restore private queue state',async()=>{
 let done;const f=fixture('admin',undefined,()=>new Promise(r=>done=r));await f.refresh();const p=f.ctx.reviewReport({itemId:'report-1'},{disabled:false});
 f.callbacks.auth('SIGNED_OUT');done({data:'2026-12-27T12:00:00Z'});await p;
 assert.equal(f.$('#actionStatus').textContent,'');assert.equal(f.$('#tasks').children.length,0);assert.equal(f.$('#change_reportsCount').textContent,'—');
});
test('change tasks link directly to amendment panel and show private text only as text',async()=>{
 const task={id:'report:1',itemId:'1',bookingId:'b',kind:'change_reports',priority:1,title:'Прибирання',reason:'Review request',detail:'<script>private report</script>',when:'2026-12-27T12:00:00Z'};
 const f=fixture('dispatcher',async()=>({tasks:[task],counts:{pending:0,unassigned:0,overdue:0,issues:0,change_reports:1,amendments:0}}));await f.refresh();
 const card=f.$('#tasks').children[0],link=card.children.find(n=>n.href);
 assert.equal(link.href,'/portal.html?order=b&view=amendments');assert.ok(card.children.some(n=>n.textContent===task.detail));assert.ok(card.children.some(n=>n.textContent==='Запит опрацьовано'));
});

