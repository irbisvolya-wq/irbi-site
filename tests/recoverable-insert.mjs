import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recoverableInsert,restorePendingInsert} from '../recoverable-insert.js';
const user='user-a',table='operating_expenses';
const payload={expense_date:'2026-12-02',category:'other',amount:120,description:'Тестова витрата',recorded_by:user};
function fixture(){
 const saved=new Map(),rows=new Map(),inserted=[];let loseResponse=false,lookupFailure=false,rejection=null;
 const storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)};
 const db={from:()=>({select:()=>({eq:(_,id)=>({maybeSingle:async()=>{if(lookupFailure)throw Error('offline');return {data:rows.get(id)||null,error:null};}})}),insert:async row=>{inserted.push(row);if(rejection)return {error:rejection};if(rows.has(row.id))return {error:{code:'23505'}};rows.set(row.id,row);if(loseResponse)throw Error('lost after commit');return {error:null};}})};
 return {db,storage,saved,rows,inserted,setLost:(value=true)=>loseResponse=value,setLookupFailure:()=>lookupFailure=true,setRejection:value=>rejection=value,run:(p=payload)=>recoverableInsert(db,table,user,p,storage)};
}
test('lost response followed by reload reconciles the existing row and never inserts twice',async()=>{
 const f=fixture();f.setLost();assert.ok((await f.run()).error);assert.deepEqual(restorePendingInsert(table,user,f.storage),payload);const id=f.inserted[0].id;
 const retry=await f.run();assert.equal(retry.error,null);assert.equal(retry.recovered,true);assert.equal(f.inserted.length,1);assert.equal(f.rows.size,1);assert.ok(f.rows.has(id));assert.equal(f.saved.size,0);
});
test('uncertain attempt refuses changed amount until original payload is reconciled',async()=>{
 const f=fixture();f.setLost();await f.run();const result=await f.run({...payload,amount:240});assert.ok(result.error);assert.equal(f.inserted.length,1);assert.equal(f.saved.size,1);
});
test('storage failure prevents any server write',async()=>{
 const f=fixture();f.storage.setItem=()=>{throw Error('disabled');};assert.ok((await f.run()).error);assert.equal(f.inserted.length,0);
});
test('failed reconciliation retains the receipt and never blindly sends again',async()=>{
 const f=fixture();f.setLookupFailure();assert.ok((await f.run()).error);assert.equal(f.inserted.length,0);assert.equal(f.saved.size,1);
});
test('known PostgreSQL validation failure permits corrected data with a fresh receipt',async()=>{
 const f=fixture();f.setRejection({code:'23514'});await f.run();assert.equal(f.saved.size,0);f.setRejection(null);assert.equal((await f.run({...payload,amount:240})).error,null);assert.notEqual(f.inserted[0].id,f.inserted[1].id);
});
test('a mismatched existing receipt cannot be treated as a successful write',async()=>{
 const f=fixture();f.setLost();await f.run();const row=[...f.rows.values()][0];row.amount=999;assert.ok((await f.run()).error);assert.equal(f.saved.size,1);assert.equal(f.inserted.length,1);
});
test('canonical field order is stable and PostgreSQL decimal strings reconcile',async()=>{
 const f=fixture();f.setLost();await f.run();const row=[...f.rows.values()][0];row.amount='120.00';const reverse=Object.fromEntries(Object.entries(payload).reverse());assert.equal((await f.run(reverse)).error,null);
});
test('receipts are isolated by user and table, and successful writes allow a new expense',async()=>{
 const f=fixture();f.setLost();await f.run();assert.equal(restorePendingInsert(table,'user-b',f.storage),null);assert.equal(restorePendingInsert('booking_expenses',user,f.storage),null);
 await f.run();f.setLost(false);assert.equal((await f.run()).error,null);assert.equal(f.rows.size,2);
});
test('concurrent requests use one primary key, including a duplicate-key response',async()=>{
 const f=fixture();const results=await Promise.all([f.run(),f.run()]);assert.ok(results.every(r=>!r.error));assert.equal(f.rows.size,1);assert.equal(f.inserted[0].id,f.inserted[1].id);
});
