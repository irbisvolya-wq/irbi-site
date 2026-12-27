import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
const {customerCreateProperties,normalizePhone,stageFor}=await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('supabase/functions/irbi-hubspot-sync/mapping.js','utf8')).toString('base64'));
test('a nameless customer syncs using real contact details without inventing a name',()=>{
 assert.deepEqual(customerCreateProperties({id:'customer',full_name:null,email:'USER@example.org',phone:null}),{external_customer_id:'customer',email:'user@example.org'});
 assert.deepEqual(customerCreateProperties({id:'customer',full_name:'  Саша  ',phone:'067 123 45 67'}),{external_customer_id:'customer',firstname:'Саша',phone:'+380671234567'});
});
test('working states map to the existing CRM stages and malformed phones are ignored',()=>{
 assert.equal(stageFor('completed'),'closedwon');assert.equal(stageFor('cancelled'),'closedlost');assert.equal(stageFor('in_progress'),'6184292542');assert.equal(stageFor('invented'),undefined);
 assert.equal(normalizePhone('bad'),null);assert.equal(normalizePhone('+380671234567'),'+380671234567');
});
test('candidate queries tolerate missing names while excluding QA and reserved test email domains',()=>{
 const source=fs.readFileSync('supabase/functions/irbi-hubspot-sync/index.ts','utf8');
 assert.equal((source.match(/coalesce\(p.full_name,''\) not ilike 'IRBI QA%'/g)||[]).length,2);
 assert.doesNotMatch(source,/nullif\(btrim\(p.full_name\),'\'\) is not null/);
 assert.match(source,/\[\.\]\(test\|invalid\|example\)\$/);
});
test('sync watermarks retain PostgreSQL microseconds instead of truncating through JavaScript dates',()=>{
 const source=fs.readFileSync('supabase/functions/irbi-hubspot-sync/index.ts','utf8');
 assert.match(source,/p\.updated_at::text as source_version/);assert.match(source,/b\.updated_at::text as source_version/);
 assert.match(source,/source_updated_at=\$\{p\.source_version\}::text::timestamptz/);assert.match(source,/source_updated_at=\$\{b\.source_version\}::text::timestamptz/);
 assert.doesNotMatch(source,/source_updated_at=\$\{[pb]\.updated_at\}/);
});
