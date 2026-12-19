// Approved display prices are loaded from the same catalog used by booking RPCs.
export const servicePricing={};
export const addonPrices={};
let catalogVersion=null,loadingCatalog=null;
export function isPriceCatalogReady(){return catalogVersion!==null;}
export function applyPriceCatalog(catalog){
 const services=['regular','general','move','repair'],addons=['balcony','fridge','oven','cabinets'];
 if(!catalog||catalog.currency!=='UAH'||!Number.isSafeInteger(catalog.version)||catalog.version<1||!catalog.services||!catalog.addons)throw Error('invalid_price_catalog');
 for(const key of services){
  const service=catalog.services[key];
  if(!service||typeof service.name!=='string'||!service.name.trim()||!service.prices)throw Error('invalid_price_catalog');
  for(let room=1;room<=4;room++){const value=service.prices[room];if(value!==null&&(!Number.isFinite(value)||value<=0))throw Error('invalid_price_catalog');}
 }
 for(const key of addons)if(!Number.isFinite(catalog.addons[key])||catalog.addons[key]<0)throw Error('invalid_price_catalog');
 for(const key of services)servicePricing[key]={name:catalog.services[key].name,prices:{...catalog.services[key].prices}};
 for(const key of addons)addonPrices[key]=catalog.addons[key];
 catalogVersion=catalog.version;
 return catalog;
}
export async function loadPriceCatalog(fetcher=fetch){
 if(isPriceCatalogReady())return {version:catalogVersion,services:servicePricing,addons:addonPrices,currency:'UAH'};
 if(loadingCatalog)return loadingCatalog;
 loadingCatalog=(async()=>{
  const response=await fetcher('https://xcfbzlyososeetbnrvhf.supabase.co/rest/v1/rpc/irbi_public_price_catalog',{
   method:'POST',headers:{apikey:'sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1','Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error('price_catalog_unavailable');
  return applyPriceCatalog(await response.json());
 })();
 try{return await loadingCatalog;}finally{loadingCatalog=null;}
}
export function quotePrice(service,rooms,addons={}){
 if(!isPriceCatalogReady())throw Error('price_catalog_unavailable');
 const base=servicePricing[service]?.prices[rooms];
 if(base==null)return null;
 return base+Object.entries(addonPrices).reduce((sum,[key,price])=>sum+(addons[key]&&!(key==='balcony'&&service==='move')?price:0),0);
}
