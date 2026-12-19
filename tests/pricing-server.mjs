import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync('pricing.js','utf8');
const fixture=JSON.parse(fs.readFileSync('tests/price-catalog.json','utf8'));
const fresh=()=>import('data:text/javascript;base64,'+Buffer.from(source+'\n// '+Math.random()).toString('base64'));
test('a calculator without a confirmed server catalog cannot return a cached or fabricated price',async()=>{
 const prices=await fresh();assert.equal(prices.isPriceCatalogReady(),false);assert.throws(()=>prices.quotePrice('regular',1),/unavailable/);
 await assert.rejects(prices.loadPriceCatalog(async()=>({ok:false})),/unavailable/);assert.equal(prices.isPriceCatalogReady(),false);
});
test('catalog loading uses one request and updated server prices feed every calculation',async()=>{
 const prices=await fresh();let requests=0;const updated=structuredClone(fixture);updated.services.regular.prices[1]=1350;updated.addons.oven=400;
 const fetcher=async(url,options)=>{requests++;assert.match(url,/irbi_public_price_catalog$/);assert.equal(options.method,'POST');return {ok:true,json:async()=>updated};};
 await Promise.all([prices.loadPriceCatalog(fetcher),prices.loadPriceCatalog(fetcher)]);assert.equal(requests,1);
 assert.equal(prices.quotePrice('regular',1,{oven:true}),1750);assert.equal(prices.servicePricing.regular.prices[1],1350);assert.equal(prices.addonPrices.oven,400);
});
test('invalid catalog is rejected atomically, and failed loading may be retried',async()=>{
 const prices=await fresh();const broken=structuredClone(fixture);broken.addons.fridge=-1;
 await assert.rejects(prices.loadPriceCatalog(async()=>({ok:true,json:async()=>broken})),/invalid_price/);
 assert.deepEqual(prices.servicePricing,{});assert.equal(prices.isPriceCatalogReady(),false);
 await prices.loadPriceCatalog(async()=>({ok:true,json:async()=>fixture}));assert.equal(prices.quotePrice('move',2,{balcony:true}),3700);
});
test('display catalog fixture matches the migration seed instead of a separate active frontend price list',()=>{
 const sql=fs.readFileSync('supabase/patches/2026-12-19_server_price_catalog.sql','utf8');assert.deepEqual(JSON.parse(sql.split('$catalog$')[1]),fixture);
 assert.ok(!source.includes('1200'));assert.ok(!source.includes('4700'));
});
