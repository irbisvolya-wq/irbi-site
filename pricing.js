// Preliminary display catalog; the server still validates every booking price.
export const servicePricing={
 regular:{name:"Підтримувальне",prices:{1:1200,2:1500,3:1800,4:2200}},
 general:{name:"Генеральне",prices:{1:2500,2:3200,3:3900,4:4700}},
 move:{name:"Заселення / виселення",prices:{1:2900,2:3700,3:4500,4:5400}},
 repair:{name:"Після ремонту",prices:{1:3000,2:4000,3:5000,4:null}}
};
export const addonPrices={balcony:300,fridge:250,oven:300,cabinets:300};
export function quotePrice(service,rooms,addons={}){
 const base=servicePricing[service]?.prices[rooms];
 if(base==null)return null;
 return base+Object.entries(addonPrices).reduce((sum,[key,price])=>sum+(addons[key]&&!(key==='balcony'&&service==='move')?price:0),0);
}
