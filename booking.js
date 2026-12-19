import {servicePricing,quotePrice,loadPriceCatalog,isPriceCatalogReady,addonPrices} from "/pricing.js?v=20261219-5";
import {withTimeout} from "/reliable-network.js?v=20261219-2";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.95.0";
const db=createClient("https://xcfbzlyososeetbnrvhf.supabase.co","sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1");
const $=s=>document.querySelector(s);
const pricing=servicePricing;
const money=x=>new Intl.NumberFormat("uk-UA").format(x)+" ₴";
const message=x=>$("#message").textContent=x;
const addonsList=["balcony","fridge","oven","cabinets"];
const requestParams=new URLSearchParams(location.search);
let submitting=false;
let activeDraftKey;
let requestToken;
let requestTokenKey;
let pendingBooking=null;
let bookingUser=null,bookingName="";
let bookingAuthVersion=0;
let estimateMode=false,pendingEstimate=null;

const draftFields=["service","rooms","propertyType","bathrooms","area","frequency"];
const contactDraftFields={scheduled:32,phone:24,address:250,apartment:30,entrance:30,floor:20,notes:500};
const allDraftFields=[...draftFields,...Object.keys(contactDraftFields)];
const draftLifetime=30*60*1000;
function draftKey(userId){
 return "irbi.booking.draft:"+userId+":"+requestParams.toString();
}
function restoreDraft(key){
 try{
  const draft=JSON.parse(sessionStorage.getItem(key));
  if(!draft)return false;
  if(!Number.isFinite(draft.updatedAt)||draft.updatedAt>Date.now()||Date.now()-draft.updatedAt>draftLifetime){
   sessionStorage.removeItem(key);
   return false;
  }
  if(!draft.fields||!draft.addons)return false;
  const fields=draft.fields;
  if(!Object.hasOwn(pricing,fields.service)||!/^[1-4]$/.test(fields.rooms)
   ||!["apartment","house","office","other"].includes(fields.propertyType)
   ||!["once","weekly","biweekly","monthly"].includes(fields.frequency)
   ||!/^([1-8])$/.test(fields.bathrooms)
   ||(fields.area!==""&&(!Number.isFinite(Number(fields.area))||Number(fields.area)<10||Number(fields.area)>1500)))return false;
  // Validate the complete snapshot before changing any form controls.
  for(const [field,maxLength] of Object.entries(contactDraftFields)){
   if(fields[field]!==undefined&&(typeof fields[field]!=="string"||fields[field].length>maxLength))return false;
  }
  for(const field of allDraftFields){
   if(fields[field]!==undefined)$("#"+field).value=fields[field];
  }
  $("#agreement").checked=false;
  for(const addon of addonsList)$("#"+addon).checked=draft.addons[addon]===true;
  return true;
 }catch{return false;}
}
function saveDraft(key){
 try{
  const fields=Object.fromEntries(allDraftFields.map(field=>[field,$("#"+field).value]));
  const addons=Object.fromEntries(addonsList.map(addon=>[addon,$("#"+addon).checked]));
  sessionStorage.setItem(key,JSON.stringify({updatedAt:Date.now(),fields,addons}));
 }catch{}
}
function clearDraft(key){
 try{sessionStorage.removeItem(key);}catch{}
}

function applyCalculatorSelection(){
 const service=requestParams.get("service"),rooms=requestParams.get("rooms");
 if(!Object.hasOwn(pricing,service)||!/^[1-4]$/.test(rooms))return;
 $("#service").value=service;
 $("#rooms").value=rooms;
 for(const addon of addonsList)$("#"+addon).checked=requestParams.get(addon)==="1"&&(addon!=="balcony"||service!=="move");
}
function setBookingBusy(busy){
 for(const id of [...allDraftFields,...addonsList,"agreement","estimateName"])$("#"+id).disabled=busy;
}
function quote(){
 if(!isPriceCatalogReady()){$("#send").disabled=true;$("#quote").textContent="Ціни недоступні";return;}
 if(pendingBooking||pendingEstimate){$("#scheduled").min="";$("#scheduled").max="";}
 const service=$("#service").value,rooms=Number($("#rooms").value);
 const addonLabels={balcony:"Балкон / лоджія",fridge:"Холодильник усередині",oven:"Духовка усередині",cabinets:"Шафи усередині"};
 for(const key of addonsList)$("#addonLabel_"+key).textContent=addonLabels[key]+(key==="balcony"&&service==="move"?" (включено)":" (+"+money(addonPrices[key])+")");
 const balcony=$("#balcony");
 balcony.disabled=service==="move";
 if(balcony.disabled)balcony.checked=false;
 const base=pricing[service]?.prices[rooms];
 $("#estimateNameField").hidden=base!=null;$("#estimateName").required=base==null;
 if(base==null){estimateMode=true;$("#quote").textContent="Індивідуально";$("#send").disabled=submitting;$("#send").textContent="Запросити оцінку";$("#quoteNote").textContent="Передамо всі заповнені деталі команді для оцінки: адресу, площу, бажаний час і побажання. Ціну узгодимо окремо. Це не бронювання.";return;}
 estimateMode=false;$("#send").textContent="Надіслати запит";
 const addons=addonsList.reduce((acc,key)=>({...acc,[key]:$("#"+key).checked}),{});
 const price=quotePrice(service,rooms,addons);
 $("#quote").textContent=money(price);$("#quoteNote").textContent="Орієнтовно. Підтвердження потрібне перед виконанням.";
 $("#send").disabled=submitting;
}
["service","rooms",...addonsList].forEach(s=>$("#"+s).addEventListener("change",quote));
$("#requestForm").addEventListener("input",event=>{
 if(activeDraftKey&&[...allDraftFields,...addonsList].includes(event.target.id))saveDraft(activeDraftKey);
});
$("#clearDraft").addEventListener("click",()=>{
 if(submitting||!activeDraftKey)return;
 if(pendingBooking||pendingEstimate){message("Спочатку перевірте збереження попередньої спроби, повторивши запит з тими самими даними. Чернетку поки не видалено.");return;}
 clearDraft(activeDraftKey);
 $("#requestForm").reset();
 applyCalculatorSelection();
 quote();
 message("Чернетку видалено. Заповніть нові дані для запиту.");
});
$("#requestForm").addEventListener("submit",async event=>{
 event.preventDefault();
 if(submitting||$("#send").disabled||!$("#agreement").checked)return;
 const submitVersion=bookingAuthVersion;
 const dt=new Date($("#scheduled").value);
 if(!Number.isFinite(dt.getTime())){message("Оберіть коректну дату.");return;}
 if(!pendingBooking&&!pendingEstimate&&dt.getTime()<Date.now()+12*3600*1000){message("Оберіть дату щонайменше за 12 годин.");return;}
 if(!pendingBooking&&!pendingEstimate&&dt.getTime()>Date.now()+90*24*3600*1000){message("Оберіть дату не пізніше ніж через 90 днів.");return;}
 submitting=true;setBookingBusy(true);
 saveDraft(activeDraftKey);
 $("#clearDraft").disabled=true;
 $("#send").disabled=true;
 message("Зберігаємо ваш запит…");
 const addons={};for(const key of addonsList)addons[key]=$("#"+key).checked;
 const args={p_service:$("#service").value,p_rooms:Number($("#rooms").value),p_scheduled_at:dt.toISOString(),p_address:$("#address").value.trim(),p_property_type:$("#propertyType").value,p_bathrooms:Number($("#bathrooms").value),p_area_m2:Number($("#area").value),p_phone:$("#phone").value.trim(),p_apartment:$("#apartment").value.trim(),p_entrance:$("#entrance").value.trim(),p_floor:$("#floor").value.trim(),p_access_notes:$("#notes").value.trim(),p_frequency:$("#frequency").value,p_addons:addons};
 try{
  if(estimateMode){await sendIndividualEstimate(args);return;}
  if(pendingEstimate)throw Error("estimate_pending_changed");
  if(pendingBooking&&JSON.stringify(pendingBooking)!==JSON.stringify(args))throw Error("pending_booking_changed");
  pendingBooking=args;$("#restorePending").hidden=false;
  try{sessionStorage.setItem(requestTokenKey+":payload",JSON.stringify(args));}catch{}
  const {data,error}=await withTimeout(db.rpc("irbi_customer_request_once",{p_request_id:requestToken,p_request:pendingBooking}));
  if(error)throw error;
  if(submitVersion!==bookingAuthVersion)return;
  if(!data)throw Error("request_unconfirmed");
  pendingBooking=null;
  try{sessionStorage.removeItem(requestTokenKey+":payload");sessionStorage.removeItem(requestTokenKey);}catch{}
  clearDraft(activeDraftKey);
  activeDraftKey=null;
  $("#content").classList.add("hide");$("#success").classList.remove("hide");
  $("#receipt").textContent="Номер запиту: "+String(data).slice(0,8);
  message("Запит збережено в IRBI.");
 }catch(err){
  if(submitVersion!==bookingAuthVersion)return;
  const validationMessages=new Set(["Оберіть час від 12 годин до 90 днів наперед","Некоректна площа","Вкажіть повну адресу","Вкажіть контактний номер телефону","Некоректна кількість санвузлів","Вкажіть тип приміщення","Некоректна періодичність","Занадто довгі примітки","Вкажіть ім’я від 2 до 120 символів","Некоректна послуга або кількість кімнат","Некоректні додаткові роботи","Некоректна додаткова робота","Для цього обсягу потрібен індивідуальний розрахунок. Залиште заявку через форму на головній"]);
  if(validationMessages.has(err.message)){pendingBooking=null;try{sessionStorage.removeItem(requestTokenKey+":payload");}catch{}}
  if(estimateMode&&(validationMessages.has(err.message)||["individual_quote_not_required","quote_rate_limited"].includes(err.message)||/^22/.test(err.code||""))){pendingEstimate=null;try{sessionStorage.removeItem("irbi.booking.full-estimate:"+bookingUser);}catch{}}
  message(err.message==="individual_quote_not_required"?"Для цього обсягу вже є розрахунок за прайсом. Оновіть сторінку й перевірте актуальні ціни.":err.message==="quote_rate_limited"?"За добу вже надіслано багато запитів на оцінку. Перевірте попередні звернення в кабінеті.":err.message==="estimate_pending_changed"?"Попередній запит на оцінку ще не підтверджено. Відновіть попередні дані кнопкою нижче та повторіть перевірку.":err.message==="pending_booking_changed"?"Є непідтверджена спроба. Відновіть попередні дані кнопкою нижче та повторіть перевірку.":validationMessages.has(err.message)?err.message:err.message==="customer_required"?"Сесію завершено. Увійдіть у клієнтський кабінет і повторіть запит.":err.message==="request_changed"?"Попередній запит уже збережено з іншими параметрами. Перевірте його в кабінеті перед створенням нового.":"Не вдалося підтвердити збереження. Повторіть запит з тими самими даними — система перевірить, чи його вже створено.");
  submitting=false;setBookingBusy(false);
  $("#clearDraft").disabled=false;
  quote();
 }
});
$("#restorePending").addEventListener("click",()=>{
 const pending=pendingBooking||pendingEstimate?.payload.details;
 if(!pending)return;
 if(pendingEstimate)$("#estimateName").value=pendingEstimate.payload.name;
 const map={service:"p_service",rooms:"p_rooms",scheduled:"p_scheduled_at",address:"p_address",propertyType:"p_property_type",bathrooms:"p_bathrooms",area:"p_area_m2",phone:"p_phone",apartment:"p_apartment",entrance:"p_entrance",floor:"p_floor",notes:"p_access_notes",frequency:"p_frequency"};
 for(const [field,key] of Object.entries(map)){
  let value=pending[key];if(field==='scheduled'){const date=new Date(value);value=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,23);}
  $("#"+field).value=String(value??"");
 }
 for(const addon of addonsList)$("#"+addon).checked=pending.p_addons[addon]===true;
 $("#agreement").checked=false;quote();message("Попередні дані відновлено. Підтвердьте умови та повторіть перевірку збереження.");
});
async function sendIndividualEstimate(args){
 if(pendingBooking)throw Error("pending_booking_changed");
 const key="irbi.booking.full-estimate:"+bookingUser;
 let attempt=pendingEstimate;try{if(!attempt)attempt=JSON.parse(sessionStorage.getItem(key));}catch{}
 const payload={name:$("#estimateName").value.trim()||bookingName,details:args};
 if(attempt&&JSON.stringify(attempt.payload)!==JSON.stringify(payload))throw Error("estimate_pending_changed");
 if(!attempt){attempt={id:crypto.randomUUID(),payload};const raw=JSON.stringify(attempt);sessionStorage.setItem(key,raw);if(sessionStorage.getItem(key)!==raw)throw Error("receipt_not_saved");}
 pendingEstimate=attempt;$("#restorePending").hidden=false;
 const estimateVersion=bookingAuthVersion;
 const result=await withTimeout(db.rpc("irbi_customer_quote_request_once",{p_request_id:attempt.id,p_request:attempt.payload.details,p_name:attempt.payload.name}));
 if(estimateVersion!==bookingAuthVersion)return;if(result.error)throw result.error;if(!result.data)throw Error("estimate_unconfirmed");
 sessionStorage.removeItem(key);pendingEstimate=null;clearDraft(activeDraftKey);
 $("#content").classList.add("hide");$("#success").classList.remove("hide");
 $("#receipt").textContent="Номер запиту на оцінку: "+result.data;
 $("#success h2").textContent="Запит на оцінку отримано";
 $("#success p:not([id])").textContent="Команда отримала адресу, площу, бажаний час і побажання. Вартість потрібно узгодити окремо. Це не підтверджене бронювання.";
 message("Повний запит на оцінку збережено в IRBI. Його можна переглянути в кабінеті.");
}
async function init(){
 const version=++bookingAuthVersion;
 await loadPriceCatalog();
 if(version!==bookingAuthVersion)return;
 const {data:{user},error}=await withTimeout(db.auth.getUser());
 if(version!==bookingAuthVersion)return;
 if(error||!user){
  const loginHref="/portal.html?"+new URLSearchParams({next:location.pathname+location.search});
  $('main > p > a[href="/portal.html"]').href=loginHref;
  message("Щоб залишити запит, увійдіть або зареєструйтеся в IRBI.");
  const a=document.createElement("a");
  a.href=loginHref;
  a.textContent="Увійти або зареєструватися";
  a.className="btn btn-primary";
  $("#message").after(a);
  return;
 }
 const {data:profile,error:pe}=await db.from("profiles").select("role,phone,full_name").eq("id",user.id).maybeSingle();
 if(version!==bookingAuthVersion)return;
 if(pe||profile?.role!=="customer"){message("Запити на прибирання оформлюються з клієнтського кабінету.");return;}
 bookingUser=user.id;bookingName=profile.full_name||"";$("#estimateName").value=bookingName;
 $("#phone").value=profile?.phone||"";
 applyCalculatorSelection();
 const repeatId=requestParams.get("repeat");
 let requestMessage="Заповніть дані для запиту.";
 if(repeatId){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(repeatId)){message("Некоректний номер повторюваної заявки.");return;}
  const {data:previous,error:repeatError}=await db.from("bookings")
   .select("service_type,rooms,property_type,bathrooms,area_m2,address,apartment,entrance,floor,access_notes,contact_phone,frequency,cleaning_features")
   .eq("id",repeatId).eq("customer_id",user.id).maybeSingle();
  if(version!==bookingAuthVersion)return;
  if(repeatError||!previous){requestMessage="Попередню заявку не знайдено. Можна оформити нову вручну.";}
  else {
   const fields={service:previous.service_type,rooms:previous.rooms,propertyType:previous.property_type,bathrooms:previous.bathrooms,area:previous.area_m2,address:previous.address,apartment:previous.apartment,entrance:previous.entrance,floor:previous.floor,notes:previous.access_notes,phone:previous.contact_phone,frequency:previous.frequency};
   for(const [key,value] of Object.entries(fields)){if(value!==null&&value!==undefined&&$("#"+key))$("#"+key).value=String(value);}
   for(const key of addonsList)$("#"+key).checked=previous.cleaning_features?.requested_addons?.[key]===true;
   requestMessage="Дані попередньої заявки перенесено. Оберіть нові дату й час.";
  }
 }
 activeDraftKey=draftKey(user.id);
 requestTokenKey="irbi.booking.request:"+user.id;
 try{requestToken=sessionStorage.getItem(requestTokenKey);const raw=sessionStorage.getItem(requestTokenKey+":payload");if(raw)pendingBooking=JSON.parse(raw);}catch{}
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestToken||""))requestToken=crypto.randomUUID();
 try{sessionStorage.setItem(requestTokenKey,requestToken);}catch{}
 if(restoreDraft(activeDraftKey))requestMessage="Відновлено чернетку запиту. Перевірте адресу, дату й час та підтвердьте умови ще раз.";
 try{pendingEstimate=JSON.parse(sessionStorage.getItem("irbi.booking.full-estimate:"+user.id));}catch{}
 $("#restorePending").hidden=!(pendingBooking||pendingEstimate);
 if(pendingBooking||pendingEstimate)requestMessage="Є непідтверджена заявка. Відновіть попередні дані та перевірте її збереження.";
 $("#content").classList.remove("hide");message(requestMessage);
 const tomorrow=new Date(Date.now()+12*3600*1000+60000);const local=new Date(tomorrow.getTime()-tomorrow.getTimezoneOffset()*60000);
 $("#scheduled").min=local.toISOString().slice(0,16);
 const latest=new Date(Date.now()+90*24*3600*1000);
 $("#scheduled").max=new Date(latest.getTime()-latest.getTimezoneOffset()*60000).toISOString().slice(0,16);quote();
}
db.auth.onAuthStateChange(event=>{
 if(event==='SIGNED_OUT'){++bookingAuthVersion;bookingUser=null;$("#content").classList.add("hide");$("#requestForm").reset();message("Сесію завершено. Увійдіть повторно.");}
});
init().catch(()=>message("Не вдалося завантажити форму. Перевірте з’єднання та перезавантажте сторінку."));
