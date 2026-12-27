const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
let source=fs.readFileSync('customer.js','utf8').replace(/^import[^\n]*\n/gm,'').replace(/^const db=createClient[^\n]*\n/m,'');source=source.slice(0,source.indexOf('db.auth.onAuthStateChange'));
const id='12345678-1234-4abc-8def-123456789012';
const booking={id,status:'confirmed',total:1200,created_at:'2020-01-01T00:00:00Z',scheduled_at:'2027-01-01T10:00:00Z'};
function fixture({focus=id,view='amendments',invalid=false,focused=async()=>({data:[booking],hasMore:false,cursor:null}),page=async()=>({data:[booking],hasMore:true,cursor:{id,createdAt:booking.created_at}})}={}){
 const nodes=[],selectors={},calls=[],mounts=[];
 class Node{constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={};this.classList={add(){},remove(){}};this.value='';this.disabled=false;nodes.push(this);}append(...children){this.children.push(...children);}replaceChildren(...children){this.children=children;}setAttribute(){}before(){}addEventListener(name,fn){this.listeners[name]=fn;}querySelector(tag){return this.children.find(n=>n.tag===tag);}querySelectorAll(tag){return this.children.filter(n=>n.tag===tag);}scrollIntoView(){this.scrolled=true;}}
 const $=selector=>selectors[selector]??=new Node(selector);
 const ctx=vm.createContext({document:{querySelector:$,createElement:tag=>new Node(tag),createTextNode:text=>text},loadCustomerOrder:async(db,user,order)=>{calls.push({user,order});return focused();},loadCustomerHistoryPage:async()=>page(),mountBookingAmendments(args){const section=new Node('details'),handle={...args,section,loads:0,load:async()=>{handle.loads++;}};mounts.push(handle);return handle;},readMessageDraft:()=>'',saveMessageDraft(){},nextStep:()=>'',db:{},Date,Intl,Number,Object,Set,String,encodeURIComponent});
 vm.runInContext(source,ctx);vm.runInContext('historyFocus='+JSON.stringify(focus)+';historyFocusView='+JSON.stringify(view)+';historyFocusInvalid='+invalid+';',ctx);
 return {ctx,nodes,calls,mounts,$,load:options=>ctx.loadHistory('customer',options),articles:()=>$('#customerHistory').children.filter(n=>n.tag==='article')};
}
test('old focused order bypasses recent-history pages and opens its amendment section',async()=>{
 const f=fixture({page:async()=>{throw Error('recent history must not be used');}});await f.load();await Promise.resolve();
 assert.deepEqual(f.calls,[{user:'customer',order:id}]);assert.equal(f.articles()[0].children[0].open,true);
 assert.equal(f.mounts[0].section.open,true);assert.equal(f.mounts[0].loads,1);assert.equal(f.mounts[0].section.scrolled,true);
 assert.equal(f.$('#historyFilters').hidden,true);assert.equal(f.$('#loadMoreHistory').hidden,true);
 assert.ok(f.$('#customerHistory').children.some(n=>n.href==='/portal.html#customerHistoryPanel'));
});
test('invalid and inaccessible links show no substitute order or private content',async()=>{
 const missing=fixture({focused:async()=>({data:[],hasMore:false,cursor:null})});await missing.load();assert.equal(missing.articles().length,0);assert.match(missing.$('#customerHistoryMessage').textContent,/не знайдено або недоступне/);
 const invalid=fixture({focus:null,invalid:true});await invalid.load();assert.equal(invalid.calls.length,0);assert.equal(invalid.articles().length,0);assert.match(invalid.$('#customerHistoryMessage').textContent,/некоректний номер/);
});
test('sign-out discards a late focused-order response',async()=>{
 let done;const f=fixture({focused:()=>new Promise(resolve=>done=resolve)});const p=f.load();f.ctx.hide();done({data:[booking],hasMore:false,cursor:null});await p;
 assert.equal(f.articles().length,0);assert.equal(f.mounts.length,0);assert.equal(f.$('#historyFilters').hidden,false);
});
test('loading older history retains existing card actions; replacing history invalidates them',async()=>{
 const f=fixture({focus:null});await f.load();const first=f.mounts[0];assert.equal(first.isCurrent(),true);
 await f.load({append:true});assert.equal(first.isCurrent(),true);
 await f.load();assert.equal(first.isCurrent(),false);assert.equal(f.mounts.at(-1).isCurrent(),true);
 f.ctx.hide();assert.equal(f.mounts.at(-1).isCurrent(),false);
});
