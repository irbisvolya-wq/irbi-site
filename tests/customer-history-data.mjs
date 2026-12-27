import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {loadCustomerHistoryPage,loadCustomerOrder}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('customer-history-data.js','utf8')).toString('base64'));
const id='00000000-0000-4000-8000-000000000001';
function fixture(rows=[],error=null){
 const calls=[];const db={from(table){calls.push(['from',table]);const q={select(...a){calls.push(['select',...a]);return q;},eq(...a){calls.push(['eq',...a]);return q;},in(...a){calls.push(['in',...a]);return q;},order(...a){calls.push(['order',...a]);return q;},ilike(...a){calls.push(['ilike',...a]);return q;},or(...a){calls.push(['or',...a]);return q;},async limit(...a){calls.push(['limit',...a]);return {data:rows,error};}};return q;}};
 return {db,calls};
}
test('first page has an explicit owner filter, stable ordering and another-page indicator',async()=>{
 const rows=Array.from({length:26},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),created_at:'2026-12-19T18:00:00.123456+00:00'}));
 const f=fixture(rows),page=await loadCustomerHistoryPage(f.db,'customer');assert.equal(page.data.length,25);assert.equal(page.hasMore,true);assert.equal(page.cursor.id,rows[24].id);
 assert.ok(f.calls.some(c=>c[0]==='eq'&&c[1]==='customer_id'&&c[2]==='customer'));
 assert.deepEqual(f.calls.filter(c=>c[0]==='order').map(c=>c[1]),['created_at','id']);
});
test('older-page cursor preserves timestamp microseconds and disambiguates identical dates by ID',async()=>{
 const f=fixture(),cursor={id,createdAt:'2026-12-19T18:00:00.123456+00:00'};await loadCustomerHistoryPage(f.db,'customer',{cursor});
 const filter=f.calls.find(c=>c[0]==='or')[1];assert.ok(filter.includes(cursor.createdAt));assert.ok(filter.includes('id.lt.'+id));
});
test('address wildcard characters are literal, full UUID search stays scoped to its owner',async()=>{
 const address=fixture();await loadCustomerHistoryPage(address.db,'customer',{search:'  10%_street  '});assert.deepEqual(address.calls.find(c=>c[0]==='ilike'),['ilike','address','%10\\%\\_street%']);
 const number=fixture();await loadCustomerHistoryPage(number.db,'customer',{search:id});assert.ok(number.calls.some(c=>c[0]==='eq'&&c[1]==='id'&&c[2]===id));assert.ok(number.calls.some(c=>c[0]==='eq'&&c[1]==='customer_id'));
});
test('active status filter includes working stages and excludes pending or closed orders',async()=>{
 const f=fixture();await loadCustomerHistoryPage(f.db,'customer',{status:'active'});const statuses=f.calls.find(c=>c[0]==='in')[2];assert.ok(statuses.includes('in_progress'));assert.ok(!statuses.includes('completed'));assert.ok(!statuses.includes('pending'));
});
test('invalid filters and cursors never issue a query; database failures never become an empty history',async()=>{
 for(const options of [{status:'admin'},{search:'x'.repeat(121)},{cursor:{id:'bad',createdAt:'today'}},{limit:101}]){
  const f=fixture();await assert.rejects(loadCustomerHistoryPage(f.db,'customer',options));assert.equal(f.calls.length,0);
 }
 const f=fixture([],Error('offline'));await assert.rejects(loadCustomerHistoryPage(f.db,'customer'),/offline/);
});
test('focused order loads directly with owner and ID filters, independently of history page filters',async()=>{
 const f=fixture([{id}]),result=await loadCustomerOrder(f.db,'customer',id.toUpperCase());
 assert.equal(result.data[0].id,id);assert.equal(result.hasMore,false);assert.equal(result.cursor,null);
 assert.deepEqual(f.calls.filter(c=>c[0]==='eq'),[['eq','customer_id','customer'],['eq','id',id]]);
 assert.deepEqual(f.calls.find(c=>c[0]==='limit'),['limit',1]);assert.equal(f.calls.some(c=>['order','ilike','in','or'].includes(c[0])),false);
});
test('missing or unauthorized focused orders remain empty; malformed IDs and failed reads stay errors',async()=>{
 assert.deepEqual((await loadCustomerOrder(fixture().db,'customer',id)).data,[]);
 const bad=fixture();await assert.rejects(loadCustomerOrder(bad.db,'customer','bad'),/invalid_order_link/);assert.equal(bad.calls.length,0);
 await assert.rejects(loadCustomerOrder(fixture([],Error('offline')).db,'customer',id),/offline/);
 await assert.rejects(loadCustomerOrder(fixture([{id:'wrong-order'}]).db,'customer',id),/invalid_order_snapshot/);
});

