import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quoteOfferState,quoteOfferFields,kyivQuoteTime} from '../quote-agreement.js';
const now=Date.parse('2026-12-19T12:00:00Z');
const offer={id:'offer',state:'offered',amount:6800,duration_minutes:240,scope:'Clean kitchen and rooms',scheduled_at:'2026-12-25T12:00:00Z',expires_at:'2026-12-23T12:00:00Z'};
test('only current open unexpired offers allow confirmation',()=>{
 const quote={processing_status:'in_progress',quote_offer:offer};assert.equal(quoteOfferState(quote,now),'offered');
 for(const [patch,expected] of [[{state:'superseded'},'superseded'],[{expires_at:'2026-12-18T12:00:00Z'},'expired'],[{scheduled_at:'2026-12-19T18:00:00Z'},'expired'],[{amount:'NaN'},'unavailable'],[{duration_minutes:null},'unavailable'],[{state:'accepted'},'unavailable'],[{state:'accepted',booking_id:'booking'},'accepted']])assert.equal(quoteOfferState({...quote,quote_offer:{...offer,...patch}},now),expected);
 assert.equal(quoteOfferState({...quote,processing_status:'closed'},now),'closed');
 assert.equal(quoteOfferState({processing_status:'closed',quote_offer:{...offer,state:'accepted',booking_id:'booking'}},now),'accepted');
});
test('offer display includes exact money, Kyiv time, duration, customer-visible scope and expiry',()=>{
 const fields=quoteOfferFields(offer);assert.equal(fields.length,5);assert.match(fields[0][1],/6.*800.*₴/);assert.match(fields[1][1],/14:00/);assert.equal(fields[2][1],'240 хв');assert.equal(fields[3][1],offer.scope);assert.match(fields[4][1],/Києва/);
});
test('Kyiv date input remains correct in winter and summer and rejects invalid or ambiguous DST hours',()=>{
 assert.equal(kyivQuoteTime('2027-01-15','10:00'),'2027-01-15T08:00:00.000Z');
 assert.equal(kyivQuoteTime('2027-07-15','10:00'),'2027-07-15T07:00:00.000Z');
 for(const args of [['2027-03-28','03:30'],['2027-10-31','03:30'],['2027-02-30','10:00'],['','10:00'],['2027-01-15','25:00']])assert.throws(()=>kyivQuoteTime(...args));
});
