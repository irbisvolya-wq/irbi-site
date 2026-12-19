const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('pricing.js','utf8').replace(/export /g,'')+'\napplyPriceCatalog('+fs.readFileSync('tests/price-catalog.json','utf8')+');\nconst pricing=servicePricing;\n'+fs.readFileSync('app.js','utf8').replace(/^import[^\n]+\n/gm,'').replace(/void updatePriceCatalog\(\);\s*$/,'');
function fixture({storage=new Map(),fetchImpl=async()=>({ok:true,json:async()=>({ok:true,id:'lead-123'})})}={}){
 const nodes=new Map(),calls=[],documentHandlers={};let counter=0;
 const document={body:{style:{}},activeElement:null,addEventListener:(type,fn)=>documentHandlers[type]=fn};
 function node(selector){
  if(nodes.has(selector))return nodes.get(selector);
  const classes=new Set();
  const el={value:'',checked:false,disabled:false,hidden:true,textContent:'',tabIndex:0,style:{},dataset:{},handlers:{},attributes:{},
   classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
   addEventListener(type,fn){this.handlers[type]=fn;},setAttribute(k,v){this.attributes[k]=v;},
   focus(){document.activeElement=this;},reportValidity(){return true;},closest(){return null;},
   querySelector:child=>node(selector+' '+child),querySelectorAll:()=>[],reset(){for(const id of ['interestName','interestContact'])node('#'+id).value='';for(const id of ['privacyAccepted','marketingConsent'])node('#'+id).checked=false;}};
  nodes.set(selector,el);return el;
 }
 document.querySelector=node;document.querySelectorAll=()=>[];
 node('#serviceType').value='regular';node('#rooms').value='2';
 const context=vm.createContext({document,sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++counter).padStart(12,'0')}`},URLSearchParams,Intl,AbortSignal,
  fetch:async(url,options)=>{calls.push({url,payload:JSON.parse(options.body),signal:options.signal});return fetchImpl(url,options);}});
 vm.runInContext(source,context);
 return {node,calls,storage,document,documentHandlers,context,fill(){node('#interestName').value='Тестовий клієнт';node('#interestContact').value='(067) 123-45-67';node('#privacyAccepted').checked=true;},submit:()=>node('#interestForm').handlers.submit({preventDefault(){}})};
}
test('normalizes Ukrainian phone and removes saved attempt only on server receipt',async()=>{
 const f=fixture();f.fill();await f.submit();assert.equal(f.calls[0].payload.contact,'+380671234567');assert.equal(f.calls[0].payload.marketingConsent,false);assert.equal(f.storage.size,0);assert.equal(f.node('#interestSuccess').hidden,false);assert.match(f.node('#interestSuccess').textContent,/lead-123/);
});
test('lost response and reload retry the identical payload despite calculator changes',async()=>{
 const storage=new Map();const first=fixture({storage,fetchImpl:async()=>{throw Error('offline');}});first.fill();await first.submit();
 assert.equal(storage.size,1);assert.equal(first.node('#interestName').disabled,true);assert.equal(first.node('#interestSuccess').hidden,true);
 const reloaded=fixture({storage});assert.equal(reloaded.node('#privacyAccepted').checked,false);await reloaded.submit();assert.equal(reloaded.calls.length,0);
 reloaded.node('#privacyAccepted').checked=true;reloaded.node('#serviceType').value='general';await reloaded.submit();
 assert.deepEqual(reloaded.calls[0].payload,first.calls[0].payload);assert.equal(storage.size,0);
});
test('duplicate click sends once; malformed success keeps the attempt and controls recover',async()=>{
 let resolve;const f=fixture({fetchImpl:()=>new Promise(r=>resolve=r)});f.fill();const first=f.submit();await f.submit();assert.equal(f.calls.length,1);
 resolve({ok:true,json:async()=>({ok:true})});await first;assert.equal(f.storage.size,1);assert.equal(f.node('#privacyAccepted').disabled,false);assert.equal(f.node('#interestForm button[type="submit"]').disabled,false);assert.equal(f.node('#interestSuccess').hidden,true);
});
test('validation failure allows correction; rate limit preserves original request',async()=>{
 for(const status of [400,413,429,500]){const f=fixture({fetchImpl:async()=>({ok:false,status})});f.fill();await f.submit();assert.equal(f.storage.size,[400,413].includes(status)?0:1);assert.equal(f.node('#interestName').disabled,![400,413].includes(status));assert.equal(f.node('#interestSuccess').hidden,true);}
});
test('invalid contact and missing consent never send; damaged storage does not break form',async()=>{
 const f=fixture({storage:new Map([['irbi.prelaunch.pending.v1','{"name":"broken"}']])});f.fill();f.node('#interestContact').value='not a phone';await f.submit();assert.equal(f.calls.length,0);
 f.fill();f.node('#privacyAccepted').checked=false;await f.submit();assert.equal(f.calls.length,0);
});
test('dialog close restores trigger focus and background interaction',()=>{
 const f=fixture();const trigger=f.node('#openInterest');f.document.activeElement=trigger;trigger.handlers.click();assert.equal(f.node('main').inert,true);assert.equal(f.document.activeElement,f.node('#interestName'));
 f.documentHandlers.keydown({key:'Escape'});assert.equal(f.document.activeElement,trigger);assert.equal(f.node('main').inert,false);assert.equal(f.node('#interestModal').attributes['aria-hidden'],'true');
});
test('keyboard focus wraps inside the dialog',()=>{
 const f=fixture();f.node('#openInterest').handlers.click();const first=f.node('[data-close]'),last=f.node('#submit');f.node('#interestModal').querySelectorAll=()=>[first,last];
 let prevented=0;f.document.activeElement=last;f.documentHandlers.keydown({key:'Tab',preventDefault(){prevented++;}});assert.equal(f.document.activeElement,first);
 f.documentHandlers.keydown({key:'Tab',shiftKey:true,preventDefault(){prevented++;}});assert.equal(f.document.activeElement,last);assert.equal(prevented,2);
});
