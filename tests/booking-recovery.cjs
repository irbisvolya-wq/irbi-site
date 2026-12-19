const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture({responses=[],estimateResponses=[],lifecycle=false}={}){
 const nodes={},handlers={},stored=new Map(),calls=[],estimates=[];let authChanged,resolveUser,profileQueries=0;
 const initial={service:'regular',rooms:'2',propertyType:'apartment',bathrooms:'1',area:'50',frequency:'once',scheduled:new Date(Date.now()+48*3600000).toISOString().slice(0,16),phone:'+380671234567',address:'IRBI test street 12',apartment:'',entrance:'',floor:'',notes:''};
 const node=id=>nodes[id]??={value:initial[id.slice(1)]||'',checked:id==='#agreement',disabled:false,textContent:'',hidden:true,classes:new Set(),classList:{add(c){nodes[id].classes.add(c);},remove(c){nodes[id].classes.delete(c);}},addEventListener:(name,fn)=>handlers[id+':'+name]=fn,reset(){for(const el of Object.values(nodes)){el.value='';el.checked=false;}}};
 const db={auth:{getUser:()=>new Promise(r=>resolveUser=r),onAuthStateChange:fn=>authChanged=fn},from(){profileQueries++;throw Error('unexpected profile query');},rpc:async(name,args)=>{calls.push({name,args});const r=responses.shift();if(r instanceof Error)throw r;return r;}};
 let source=fs.readFileSync('booking.js','utf8').replace(/^import[^\n]+\n/gm,'');
 if(!lifecycle)source=source.replace(/db\.auth\.onAuthStateChange\(event=>\{[\s\S]*?\n\}\);/,'').replace(/init\(\)\.catch\([^\n]+\);\s*$/,'');
 source=fs.readFileSync('pricing.js','utf8').replace(/export /g,'')+'\napplyPriceCatalog('+fs.readFileSync('tests/price-catalog.json','utf8')+');\n'+source;
 const context=vm.createContext({document:{querySelector:node},createClient:()=>db,location:{search:''},URLSearchParams,withTimeout:p=>p,
  sessionStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)},crypto:require('node:crypto').webcrypto,
  fetch:async(url,options)=>{estimates.push(JSON.parse(options.body));const r=estimateResponses.shift();if(r instanceof Error)throw r;return r;},console});
 vm.runInContext(source,context);
 if(!lifecycle)vm.runInContext("requestToken='00000000-0000-4000-8000-000000000001';requestTokenKey='receipt';activeDraftKey='draft';bookingUser='user';bookingName='Test client';",context);
 return {node,stored,calls,estimates,context,handlers,submit:()=>handlers['#requestForm:submit']({preventDefault(){}}),run:code=>vm.runInContext(code,context),signOut:()=>authChanged('SIGNED_OUT'),resolveUser:r=>resolveUser(r),profileQueries:()=>profileQueries};
}
test('uncertain booking cannot be replaced or erased, and restores the exact original parameters',async()=>{
 const f=fixture({responses:[Error('offline'),{data:'saved-id',error:null}]});await f.submit();assert.equal(f.calls.length,1);assert.ok(f.stored.has('receipt:payload'));
 f.node('#address').value='Changed address 99';await f.submit();assert.equal(f.calls.length,1);assert.match(f.node('#message').textContent,/попередні дані/);
 f.handlers['#clearDraft:click']();assert.ok(f.stored.has('draft'));assert.ok(f.stored.has('receipt:payload'));
 f.handlers['#restorePending:click']();assert.equal(f.node('#address').value,'IRBI test street 12');assert.equal(f.node('#agreement').checked,false);
 f.node('#agreement').checked=true;await f.submit();assert.equal(f.calls.length,2);assert.deepEqual(f.calls[0].args,f.calls[1].args);assert.equal(f.stored.has('receipt:payload'),false);
});
test('known validation rejection unlocks corrected booking parameters',async()=>{
 const f=fixture({responses:[{error:{message:'Вкажіть повну адресу'}},{data:'saved-id',error:null}]});await f.submit();assert.equal(f.stored.has('receipt:payload'),false);
 f.node('#address').value='Corrected street 99';await f.submit();assert.equal(f.calls.length,2);assert.equal(f.calls[1].args.p_request.p_address,'Corrected street 99');
});
test('full individual estimate preserves all fields and retries one receipt without a fabricated booking',async()=>{
 const f=fixture({responses:[Error('offline'),{data:'estimate-id',error:null}]});f.node('#service').value='repair';f.node('#rooms').value='4';f.run('quote()');
 assert.equal(f.node('#send').disabled,false);await f.submit();assert.equal(f.calls[0].name,'irbi_customer_quote_request_once');assert.ok(f.stored.has('irbi.booking.full-estimate:user'));
 await f.submit();assert.equal(f.calls.length,2);assert.deepEqual(f.calls[0].args,f.calls[1].args);assert.equal(f.calls[1].args.p_request.p_address,'IRBI test street 12');assert.equal(f.calls[1].args.p_request.p_area_m2,50);
 assert.equal(f.stored.has('irbi.booking.full-estimate:user'),false);assert.match(f.node('#message').textContent,/Повний запит/);assert.match(f.node('#receipt').textContent,/estimate-id/);
});
test('definitive full-quote validation rejection permits correction without trapping the receipt',async()=>{
 const f=fixture({responses:[{error:{message:'Некоректна площа'}},{data:'estimate-id',error:null}]});f.node('#service').value='repair';f.node('#rooms').value='4';f.run('quote()');await f.submit();
 assert.equal(f.stored.has('irbi.booking.full-estimate:user'),false);f.node('#area').value='110';await f.submit();assert.equal(f.calls.length,2);assert.equal(f.calls[1].args.p_request.p_area_m2,110);
});
test('editing an uncertain full quote is blocked until its complete original data is restored',async()=>{
 const f=fixture({responses:[Error('offline'),{data:'estimate-id',error:null}]});f.node('#service').value='repair';f.node('#rooms').value='4';f.run('quote()');await f.submit();
 f.node('#address').value='Changed address';await f.submit();assert.equal(f.calls.length,1);assert.match(f.node('#message').textContent,/попередні дані/);
 f.handlers['#restorePending:click']();f.node('#agreement').checked=true;await f.submit();assert.deepEqual(f.calls[0].args,f.calls[1].args);
});
test('sign-out invalidates an initialization response before profile data can load',async()=>{
 const f=fixture({lifecycle:true});await new Promise(setImmediate);f.signOut();f.resolveUser({data:{user:{id:'old-user'}}});await new Promise(setImmediate);
 assert.equal(f.profileQueries(),0);assert.ok(f.node('#content').classes.has('hide'));assert.match(f.node('#message').textContent,/Сесію завершено/);
});
