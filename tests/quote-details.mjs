import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const load=name=>import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync(name,'utf8')).toString('base64'));
const {quoteDetailFields}=await load('quote-details.js');
const {leadActions}=await load('leads-data.js');
test('complete quote details include access instructions, apartment, area, wishes and requested extras',()=>{
 const rows=quoteDetailFields({p_service:'repair',p_rooms:4,p_property_type:'apartment',p_bathrooms:2,p_area_m2:100,p_address:'Test street 12',p_apartment:'7',p_entrance:'2',p_floor:'3',p_phone:'+380000000000',p_access_notes:'Call before arrival',p_frequency:'once',p_scheduled_at:'2026-12-25T10:00:00+02:00',p_addons:{oven:true}});
 assert.equal(rows.length,13);assert.ok(rows.some(([k,v])=>k==='Адреса'&&v==='Test street 12'));assert.ok(rows.some(([k,v])=>k==='Доступ і побажання'&&v==='Call before arrival'));assert.ok(rows.some(([k,v])=>k==='Додаткові роботи'&&v==='Духовка усередині'));assert.ok(rows.some(([k,v])=>k==='Квартира / офіс'&&v==='7'));
});
test('quote processing does not offer the unrelated launch-notification action',()=>{
 assert.deepEqual(leadActions({processing_owner:'staff',processing_status:'in_progress',request_details:{}},'dispatcher','staff'),['note','close']);
 assert.ok(leadActions({processing_owner:'staff',processing_status:'in_progress'},'dispatcher','staff').includes('notify'));
});
