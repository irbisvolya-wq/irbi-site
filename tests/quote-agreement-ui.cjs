const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const helpers=fs.readFileSync('quote-agreement.js','utf8').replace(/export /g,'');
const lead={id:'12345678-1234-1234-1234-123456789012',processing_status:'in_progress',processing_owner:'staff',processing_updated_at:'2026-12-19T12:00:00Z'};
function fixture(kind,rpc){
 const nodes=[],selectors={},calls=[];
 class Node{constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.style={};this.value='';this.disabled=false;this.classList={add(){},remove(){},toggle(){}};nodes.push(this);}append(...children){this.children.push(...children);}replaceChildren(...children){this.children=children;}setAttribute(){}addEventListener(n,f){this.listeners[n]=f;}reportValidity(){return true;}querySelector(){return null;}before(){}remove(){}}
 const $=s=>selectors[s]??=new Node(s);
 let serial=0;const db={rpc:async(...args)=>{calls.push(args);return rpc(...args);},auth:{getUser:async()=>{throw Error('history unavailable');},onAuthStateChange(){} }};
 const ctx=vm.createContext({document:{querySelector:$,createElement:t=>new Node(t),createTextNode:t=>t},db,createClient:()=>db,Intl,Date,Number,Object,Set,Map,JSON,String,crypto:{randomUUID:()=>`request-${++serial}`},setTimeout(){},leadStatuses:{},loadLeadPage:async()=>{throw Error('refresh unavailable');}});
 let source=fs.readFileSync(kind==='staff'?'leads.js':'customer.js','utf8').replace(/^import[^\n]*\n/gm,'');
 source=source.replace(/\nload\(\);\s*$/,'').replace(/void refreshCustomer\(\);/g,'');
 vm.runInContext(helpers+'\n'+source,ctx);
 const card=new Node('article');
 if(kind==='staff'){vm.runInContext("currentUser={id:'staff'};role='dispatcher';",ctx);ctx.showQuoteForm(lead,card);}
 return {ctx,nodes,calls,$,card,openCustomer(quote){ctx.appendCustomerQuoteOffer(quote,card,0);},submit(){return nodes.find(n=>n.tag==='form').onsubmit({preventDefault(){}});},fill(){const inputs=nodes.filter(n=>n.tag==='input');inputs[0].value='6800';inputs[1].value='2027-01-15';inputs[2].value='10:00';inputs[3].value='240';nodes.find(n=>n.tag==='textarea').value='Kitchen and all rooms';return inputs;}};
}
test('staff uncertain proposal retries same receipt and blocks changed terms',async()=>{
 const f=fixture('staff',async()=>{throw Error('offline');});const fields=f.fill();await f.submit();await f.submit();assert.equal(f.calls.length,2);assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(f.calls[0][1].p_scheduled_at,'2027-01-15T08:00:00.000Z');fields[0].value='6900';await f.submit();assert.equal(f.calls.length,2);assert.equal(fields[0].disabled,false);
});
test('staff known validation rejection permits corrected proposal',async()=>{
 const f=fixture('staff',async()=>({error:{message:'invalid_quote_offer'}}));const fields=f.fill();await f.submit();fields[0].value='6900';await f.submit();assert.equal(f.calls.length,2);assert.notEqual(f.calls[0][1].p_request,f.calls[1][1].p_request);
});
const quote={processing_status:'in_progress',quote_offer:{id:'offer',state:'offered',amount:6800,duration_minutes:240,scope:'All rooms and kitchen',scheduled_at:'2099-01-15T08:00:00Z',expires_at:'2099-01-01T08:00:00Z'}};
test('customer must explicitly agree; uncertain retry uses exact offer, success survives history failure',async()=>{
 let n=0;const f=fixture('customer',async()=>{if(++n===1)throw Error('offline');return {data:'booking-id',error:null};});f.openCustomer(quote);const button=f.nodes.find(n=>n.textContent==='Підтвердити умови та замовлення'),check=f.nodes.find(n=>n.type==='checkbox');await button.onclick();assert.equal(f.calls.length,0);check.checked=true;check.listeners.change();await button.onclick();assert.equal(button.disabled,false);await button.onclick();assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(button.hidden,true);assert.match(f.nodes.at(-1).textContent,/повторне підтвердження не потрібне/);
});
test('customer sign-out invalidates late acceptance and expired offers have no confirm action',async()=>{
 let resolve;const f=fixture('customer',()=>new Promise(r=>resolve=r));f.openCustomer(quote);const button=f.nodes.find(n=>n.textContent==='Підтвердити умови та замовлення'),check=f.nodes.find(n=>n.type==='checkbox');check.checked=true;const p=button.onclick();vm.runInContext('++customerLoadVersion',f.ctx);resolve({data:'booking-id'});await p;assert.equal(button.hidden,undefined);assert.doesNotMatch(f.nodes.at(-1).textContent,/Номер замовлення/);
 const expired=fixture('customer',async()=>({}));expired.openCustomer({...quote,processing_status:'closed'});assert.equal(expired.nodes.some(n=>n.textContent==='Підтвердити умови та замовлення'),false);
});
