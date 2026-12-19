const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
function fixture(){
 const nodes={},stored=new Map(),handlers={};
 const values={service:'regular',rooms:'2',propertyType:'apartment',bathrooms:'1',area:'50',frequency:'once',scheduled:'2026-12-15T10:00',phone:'+380123456789',address:'Вулиця Тестова, 12',apartment:'5',entrance:'2',floor:'3',notes:'Зателефонувати перед приїздом'};
 const $=key=>nodes[key]??={value:values[key.slice(1)]||'',checked:key==='#agreement',disabled:false,textContent:'',addEventListener:(event,fn)=>handlers[key+':'+event]=fn,reset(){for(const [key,node] of Object.entries(nodes)){node.value=values[key.slice(1)]||'';node.checked=false;}}};
 const source=fs.readFileSync('booking.js','utf8').replace(/^import[^\n]+\n/gm,'').replace(/db\.auth\.onAuthStateChange\(event=>\{[\s\S]*?\n\}\);/,'').replace(/init\(\)\.catch\([^\n]+\);\s*$/,'');
 const ctx=vm.createContext({createClient:()=>({}),document:{querySelector:$},location:{search:''},withTimeout:p=>p,URLSearchParams,sessionStorage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},console});
 vm.runInContext(fs.readFileSync('pricing.js','utf8').replace(/export /g,'')+'\napplyPriceCatalog('+fs.readFileSync('tests/price-catalog.json','utf8')+');\n'+source,ctx);vm.runInContext("activeDraftKey='draft';",ctx);
 return {ctx,stored,$,handlers,run:code=>vm.runInContext(code,ctx)};
}
test('reload restores contact, address, time and cleaning fields without restoring consent',()=>{
 const f=fixture();f.$('#fridge').checked=true;f.run("saveDraft('draft')");
 for(const id of ['phone','address','apartment','entrance','floor','notes','scheduled','area'])f.$('#'+id).value='';
 f.$('#fridge').checked=false;
 assert.equal(f.run("restoreDraft('draft')"),true);
 assert.equal(f.$('#address').value,'Вулиця Тестова, 12');assert.equal(f.$('#phone').value,'+380123456789');assert.equal(f.$('#scheduled').value,'2026-12-15T10:00');assert.equal(f.$('#notes').value,'Зателефонувати перед приїздом');assert.equal(f.$('#apartment').value,'5');assert.equal(f.$('#floor').value,'3');assert.equal(f.$('#entrance').value,'2');assert.equal(f.$('#fridge').checked,true);assert.equal(f.$('#agreement').checked,false);
});
test('contact edits save the draft, and explicit deletion removes stored personal data',()=>{
 const f=fixture();f.$('#address').value='Інша вулиця, 20';f.handlers['#requestForm:input']({target:{id:'address'}});assert.equal(JSON.parse(f.stored.get('draft')).fields.address,'Інша вулиця, 20');f.$('#agreement');f.handlers['#clearDraft:click']();assert.equal(f.stored.has('draft'),false);assert.equal(f.$('#agreement').checked,false);
});
test('expired drafts and malformed contact snapshots never overwrite the form',()=>{
 const f=fixture();f.run("saveDraft('draft')");const draft=JSON.parse(f.stored.get('draft'));draft.updatedAt-=31*60*1000;f.stored.set('draft',JSON.stringify(draft));assert.equal(f.run("restoreDraft('draft')"),false);assert.equal(f.stored.has('draft'),false);
 f.run("saveDraft('draft')");const invalid=JSON.parse(f.stored.get('draft'));invalid.fields.address={bad:true};invalid.fields.rooms='4';f.stored.set('draft',JSON.stringify(invalid));assert.equal(f.run("restoreDraft('draft')"),false);assert.equal(f.$('#rooms').value,'2');
});
test('older drafts without contact fields remain readable and preserve profile phone',()=>{
 const f=fixture();f.run("saveDraft('draft')");const draft=JSON.parse(f.stored.get('draft'));for(const field of ['scheduled','phone','address','apartment','entrance','floor','notes'])delete draft.fields[field];f.stored.set('draft',JSON.stringify(draft));assert.equal(f.run("restoreDraft('draft')"),true);assert.equal(f.$('#phone').value,'+380123456789');
});
