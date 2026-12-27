import {quoteOfferState,quoteOfferFields,quoteAgreementErrors} from '/quote-agreement.js?v=20261219-6';
import {quoteDetailFields} from "/quote-details.js?v=20261219-5";
import {loadCustomerHistoryPage,loadCustomerOrder} from "/customer-history-data.js?v=20261227-5";
import {readOrderTarget} from "/order-navigation.js?v=20261227-5";
import {mountBookingAmendments} from "/booking-amendments.js?v=20261227-3";
import {sendMessageOnce,readMessageDraft,saveMessageDraft} from "/recoverable-message.js?v=20261219-2";
import {nextStep,readableError} from "/workplace-copy.js?v=20261217-1";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.95.0";
const db=createClient("https://xcfbzlyososeetbnrvhf.supabase.co","sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1");
const $=s=>document.querySelector(s);
const labels={pending:"Очікує підтвердження",confirmed:"Підтверджено",assigned:"Призначено клінера",accepted:"Клінер прийняв",en_route:"Клінер у дорозі",arrived:"Клінер на місці",in_progress:"Виконується",completed:"Завершено",cancelled:"Скасовано"};
const services={regular:"Підтримувальне",general:"Генеральне",move:"Заселення / виселення",repair:"Після ремонту"};
const date=v=>v?new Date(v).toLocaleString("uk-UA",{dateStyle:"medium",timeStyle:"short"}):"—";
const money=v=>v===null||v===undefined||v===""?"Не вказано":new Intl.NumberFormat("uk-UA",{maximumFractionDigits:2}).format(Number(v))+" ₴";
const frequencies={once:"Один раз",weekly:"Щотижня",biweekly:"Раз на 2 тижні",monthly:"Щомісяця"};
const agreedStatuses=new Set(["confirmed","assigned","accepted","en_route","arrived","in_progress","completed"]);
const note=(text)=>{$("#customerHistoryMessage").textContent=text;};
const field=(parent,label,value)=>{
 const p=document.createElement("p");
 const b=document.createElement("strong");b.textContent=label+": ";
 p.append(b,document.createTextNode(String(value??"—")));parent.append(p);
};
let signedIn=false;
let customerLoadVersion=0,historyLoadVersion=0;
let historyContextVersion=0;
let historyCursor=null,historyUser=null,historyShown=0,historyBusy=false;
let historyFilters={status:"all",search:""};
let historyFocus=null,historyFocusView=null,historyFocusInvalid=false;
async function loadCustomer(){
 const version=++customerLoadVersion;
 const {data:{user},error}=await db.auth.getUser();
 if(version!==customerLoadVersion)return;
 if(error||!user){signedIn=false;hide();return;}
 const {data:profile,error:pe}=await db.from("profiles").select("role,full_name,phone").eq("id",user.id).maybeSingle();
 if(version!==customerLoadVersion)return;
 if(pe||profile?.role!=="customer"){signedIn=false;hide();return;}
 signedIn=true;
 $("#customerProfilePanel").classList.remove("hidden");
 $("#customerHistoryPanel").classList.remove("hidden");
 $("#customerProfileName").value=profile.full_name||"";
 $("#customerProfilePhone").value=profile.phone||"";
 void loadQuoteRequests(version);
 const target=readOrderTarget(location);
 historyFocus=target.id;historyFocusView=target.view;historyFocusInvalid=target.invalid;
 await loadHistory(user.id);
 if(version===customerLoadVersion&&!target.id&&!target.invalid&&location.hash==='#customerHistoryPanel')$("#customerHistoryPanel").scrollIntoView?.({block:'start'});
}
async function loadQuoteRequests(version){
 const panel=$("#customerQuotesPanel"),root=$("#customerQuotes"),status=$("#customerQuotesStatus");
 panel.classList.remove("hidden");root.replaceChildren();status.textContent="Завантажуємо запити на оцінку…";
 try{
  const {data,error}=await db.rpc("irbi_customer_quote_requests");if(version!==customerLoadVersion)return;if(error)throw error;
  if(!Array.isArray(data))throw Error("invalid_quote_snapshot");
  status.textContent=data.length?"Запити на оцінку: "+data.length+". Підтверджені пропозиції також доступні в історії замовлень.":"Запитів на індивідуальну оцінку ще немає.";
  const labels={new:"Отримано",in_progress:"У роботі",notified:"У роботі",closed:"Звернення закрито"};
  for(const quote of data){
   const card=document.createElement("details");card.className="notice";card.style.margin="12px 0";
   const summary=document.createElement("summary");summary.textContent=String(quote.id).slice(0,8)+" · "+(quoteOfferState(quote)==="accepted"?"Умови підтверджено":labels[quote.processing_status]||"Стан уточнюється")+" · "+date(quote.created_at);card.append(summary);
   field(card,"Номер запиту",quote.id);
   appendCustomerQuoteOffer(quote,card,version);
   for(const [label,value] of quoteDetailFields(quote.details))field(card,label,value);
   root.append(card);
  }
 }catch{if(version===customerLoadVersion)status.textContent="Запити на оцінку не вдалося завантажити. Оновіть історію, щоб повторити спробу.";}
}
function hide(){
 ++historyContextVersion;
 historyFocus=null;historyFocusView=null;historyFocusInvalid=false;$("#historyFilters").hidden=false;
 $("#customerQuotesPanel").classList.add("hidden");$("#customerQuotes").replaceChildren();$("#customerQuotesStatus").textContent="";
 $("#historySearch").value="";$("#historyStatus").value="all";
 ++historyLoadVersion;historyCursor=null;historyUser=null;historyShown=0;historyBusy=false;$("#loadMoreHistory").hidden=true;
 $("#customerProfilePanel").classList.add("hidden");
 $("#customerHistoryPanel").classList.add("hidden");
 $("#customerHistory").replaceChildren();
 $("#customerProfileName").value="";$("#customerProfilePhone").value="";$("#customerProfileMessage").textContent="";
}
async function loadHistory(userId,{append=false}={}){
 const focused=historyFocus!==null||historyFocusInvalid;
 if(focused&&append)return;
 if(!append)++historyContextVersion;
 const context=historyContextVersion;
 const version=++historyLoadVersion;
 historyUser=userId;historyBusy=true;$("#loadMoreHistory").disabled=true;
 const root=$("#customerHistory");
 const opened=new Set([...(root.querySelectorAll?.('article')||[])].filter(article=>article.querySelector('details')?.open).map(article=>article.id));
 if(!append){historyCursor=null;historyShown=0;root.replaceChildren();$("#loadMoreHistory").hidden=true;}
 $("#historyFilters").hidden=focused;
 if(focused){const all=document.createElement('a');all.href='/portal.html#customerHistoryPanel';all.className='btn btn-secondary';all.textContent='Усі мої замовлення';root.append(all);}
 if(historyFocusInvalid){historyBusy=false;$("#loadMoreHistory").disabled=false;note('Посилання містить некоректний номер замовлення. Відкрийте всі свої замовлення.');return;}
 note("Завантаження заявок…");
 let snapshot;
 if(!append)historyFilters={status:$("#historyStatus").value||"all",search:$("#historySearch").value||""};
 try{snapshot=historyFocus?await loadCustomerOrder(db,userId,historyFocus):await loadCustomerHistoryPage(db,userId,{...historyFilters,cursor:append?historyCursor:null});}
 catch{if(version===historyLoadVersion){historyBusy=false;$("#loadMoreHistory").disabled=false;note(append?"Старіші заявки не завантажено. Повторіть спробу; поточний список збережено.":"Не вдалося завантажити історію. Перевірте з’єднання та повторіть спробу.");}return;}
 if(version!==historyLoadVersion)return;
 const {data,hasMore,cursor}=snapshot;
 historyCursor=cursor;historyShown+=data.length;historyBusy=false;$("#loadMoreHistory").disabled=false;$("#loadMoreHistory").hidden=!hasMore;
 if(!data.length&&!append){note(focused?'Замовлення не знайдено або недоступне цьому обліковому запису. Відкрийте всі свої замовлення.':$("#historySearch").value||$("#historyStatus").value&&$("#historyStatus").value!=='all'?"За цими умовами заявок не знайдено. Змініть пошук або стан.":"Заявок ще немає. Натисніть «Створити запит», щоб обрати прибирання, дату й адресу.");return;}
 note(focused?'Відкрито замовлення за посиланням. Поточні умови й переписка — нижче.':"Показано заявок: "+historyShown+(hasMore?". Старіші можна завантажити нижче.":". Усі заявки за цими умовами завантажені."));
 for(const b of data){
  const article=document.createElement("article");article.id="order-"+b.id;article.style.cssText="border:1px solid #d6e5dc;border-radius:12px;padding:14px;margin:12px 0";
  const details=document.createElement("details");details.open=opened.has(article.id)||b.id===historyFocus;
  const summary=document.createElement("summary");summary.style.cursor="pointer";
  summary.textContent=b.id.slice(0,8)+" · "+(services[b.service_type]||b.service_type||"Прибирання")+" · "+date(b.scheduled_at)+" · "+(labels[b.status]||b.status)+" · "+money(b.total);
  details.append(summary);
  const nextHint=document.createElement("p");nextHint.className="notice";nextHint.textContent=nextStep("customer",b.status);details.append(nextHint);
  const body=document.createElement("div");body.className="notice";
  field(body,"Номер",b.id);
  field(body,"Статус",labels[b.status]||b.status);
  field(body,"Дата заявки",date(b.created_at));
  const agreed=agreedStatuses.has(b.status);
  field(body,agreed?"Погоджений початок":"Бажаний час",date(b.scheduled_at));
  field(body,agreed?"Погоджена вартість":"Попередня вартість",money(b.total));
  if(b.duration_minutes)field(body,"Планова тривалість",b.duration_minutes+" хв");
  if(agreed&&b.scheduled_end_at)field(body,"Планове завершення",date(b.scheduled_end_at));
  if(b.status==="pending"){const reminder=document.createElement("p");reminder.textContent="Час і остаточна вартість ще потребують підтвердження IRBI.";body.append(reminder);if(b.scheduled_at&&new Date(b.scheduled_at)<new Date()){const overdue=document.createElement("p");overdue.className="notice";overdue.setAttribute("role","status");overdue.textContent="Бажаний час уже минув. Напишіть команді IRBI в переписці нижче, щоб погодити нову дату.";body.append(overdue);}}
  field(body,"Адреса",[b.address,b.apartment?"кв. "+b.apartment:"",b.entrance?"під’їзд "+b.entrance:"",b.floor?"поверх "+b.floor:""].filter(Boolean).join(", "));
  field(body,"Телефон",b.contact_phone);
  field(body,"Кімнати / санвузли",(b.rooms??"—")+" / "+(b.bathrooms??"—"));
  field(body,"Площа",b.area_m2?b.area_m2+" м²":"—");
  field(body,"Примітки",b.access_notes||"—");
  if(b.cleaning_features?.agreed_scope)field(body,"Узгоджений склад робіт",b.cleaning_features.agreed_scope);
  field(body,"Періодичність",frequencies[b.frequency]||b.frequency||"—");
  const addons=b.cleaning_features?.requested_addons||{};
  const addonLabels={balcony:"Балкон",fridge:"Холодильник",oven:"Духовка",cabinets:"Шафи"};
  const chosen=Object.entries(addons).filter(([key,value])=>value===true&&addonLabels[key]).map(([key])=>addonLabels[key]);
  field(body,"Додаткові роботи",chosen.join(", ")||"—");
  if(b.cancellation_reason)field(body,"Причина скасування",b.cancellation_reason);
  const actions=document.createElement("div");actions.className="portal-actions";
  const again=document.createElement("a");again.className="btn btn-secondary";again.href="/booking.html?repeat="+encodeURIComponent(b.id);again.textContent="Повторити заявку";actions.append(again);
  if(b.status==="pending"){
   const cancel=document.createElement("button");cancel.type="button";cancel.className="btn btn-secondary";cancel.textContent="Скасувати запит";
   cancel.onclick=async()=>{
    if(cancel.disabled||!confirm("Скасувати заявку "+b.id.slice(0,8)+"?"))return;
    cancel.disabled=true;note("Скасовуємо заявку…");
    try{
     const {error}=await db.rpc("irbi_customer_cancel_request",{p_booking:b.id});
     if(error)throw error;
     window.location.reload();
    }catch{note("Не вдалося скасувати запит. Перевірте актуальний статус заявки та з’єднання.");}
    finally{cancel.disabled=false;}
   };
   actions.append(cancel);
  }
  body.append(actions);
  const amendments=mountBookingAmendments({db,booking:b,role:'customer',userId,block:body,refresh:()=>loadHistory(userId),isCurrent:()=>context===historyContextVersion});
  const chat=document.createElement("section");chat.style.cssText="margin-top:16px;border-top:1px solid #bed7c8;padding-top:12px";
  const chatHeading=document.createElement("h4");chatHeading.textContent="Повідомлення по заявці";chat.append(chatHeading);
  const chatStatus=document.createElement("p");chatStatus.setAttribute("role","status");
  const history=document.createElement("div");chat.append(chatStatus,history);
  const form=document.createElement("form"),input=document.createElement("textarea"),send=document.createElement("button");
  input.rows=3;input.maxLength=2000;input.required=true;input.placeholder="Ваше запитання команді IRBI";input.style.cssText="width:100%;max-width:100%;padding:10px";
  input.value=readMessageDraft(userId,b.id);
  input.addEventListener("input",()=>saveMessageDraft(userId,b.id,input.value));
  send.type="submit";send.className="btn btn-primary";send.textContent="Надіслати повідомлення";form.append(input,send);
  let chatRefreshVersion=0;
  async function refreshChat(){
   const version=++chatRefreshVersion;
   const {data,error}=await db.from("irbi_booking_messages").select("sender_id,audience,body,created_at").eq("booking_id",b.id).order("created_at",{ascending:false}).limit(100);
   if(version!==chatRefreshVersion)return;
   if(error){chatStatus.textContent=readableError(error,"Не вдалося завантажити переписку. Закрийте й відкрийте заявку, щоб повторити спробу.");return;}
   history.replaceChildren();chatStatus.textContent=data?.length?"":"Повідомлень ще немає.";
   for(const m of (data||[]).reverse()){const p=document.createElement("p");p.style.cssText="padding:9px;border-radius:8px;background:#eaf4ed;margin:8px 0";p.textContent=(m.audience==="staff"?"Ви":"Команда IRBI")+" · "+date(m.created_at)+" — "+m.body;history.append(p);}
  }
  details.addEventListener("toggle",()=>{if(details.open)refreshChat().catch(()=>{chatStatus.textContent="Не вдалося завантажити переписку. Закрийте й відкрийте деталі заявки, щоб повторити спробу.";});});
  form.addEventListener("submit",async e=>{
   e.preventDefault();if(send.disabled||!input.value.trim())return;
   send.disabled=true;input.disabled=true;chatStatus.textContent="Надсилаємо…";
   try{
    await sendMessageOnce(db,b.id,input.value.trim());
    input.value="";
    try{await refreshChat();}catch{chatStatus.textContent="Повідомлення надіслано. Оновіть заявку, щоб завантажити переписку.";}
   }catch{chatStatus.textContent="Збереження повідомлення не підтверджено. Повторіть з тим самим текстом — система перевірить попередню спробу. Якщо текст змінено, відкрийте заявку повторно, щоб відновити попередній.";}
   finally{send.disabled=false;input.disabled=false;}
  });
  chat.append(form);body.append(chat);
  details.append(body);article.append(details);root.append(article);
  if(b.id===historyFocus){
   if(historyFocusView==='amendments'&&amendments){amendments.section.open=true;void amendments.load().then(()=>{if(context===historyContextVersion)amendments.section.scrollIntoView?.({block:'start'});});}
   else (historyFocusView==='messages'?chat:article).scrollIntoView?.({block:'start'});
  }
 }
}
$("#customerProfileForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!signedIn)return;
 const name=$("#customerProfileName").value.trim(),phone=$("#customerProfilePhone").value.trim();
 const button=e.currentTarget.querySelector('button[type="submit"]');
 if(button.disabled)return;
 button.disabled=true;$("#customerProfileMessage").textContent="Зберігаємо…";
 try{
  const {error}=await db.rpc("irbi_customer_update_profile",{p_name:name,p_phone:phone});
  if(error)throw error;
  $("#customerProfileMessage").textContent="Контактні дані оновлено.";
 }catch{$("#customerProfileMessage").textContent="Не вдалося зберегти контакти. Перевірте з’єднання та повторіть спробу.";}
 finally{button.disabled=false;}
});
$("#historyFilters").addEventListener("submit",event=>{event.preventDefault();if(historyUser)void loadHistory(historyUser);});
$("#loadMoreHistory").addEventListener("click",()=>{if(historyUser&&!historyBusy)void loadHistory(historyUser,{append:true});});
const refreshHistory=document.createElement("button");refreshHistory.type="button";refreshHistory.className="btn btn-secondary";refreshHistory.textContent="Оновити історію";$("#customerHistoryMessage").before(refreshHistory);
async function refreshCustomer(){try{await loadCustomer();}catch{note("Не вдалося завантажити дані. Перевірте з’єднання та повторіть спробу.");}}
refreshHistory.onclick=async()=>{if(refreshHistory.disabled)return;refreshHistory.disabled=true;try{await refreshCustomer();}finally{refreshHistory.disabled=false;}};
db.auth.onAuthStateChange((event)=>{if(event==="TOKEN_REFRESHED")return;if(event==="SIGNED_OUT"){++customerLoadVersion;signedIn=false;hide();}setTimeout(()=>void refreshCustomer(),0);});
void refreshCustomer();

function appendCustomerQuoteOffer(quote,card,version){
 const state=quoteOfferState(quote),o=quote.quote_offer;
 const texts={none:'Очікуємо пропозицію координатора.',offered:'Перевірте ціну, час і склад робіт перед підтвердженням.',accepted:'Умови підтверджено. Замовлення доступне в історії.',expired:'Строк пропозиції минув. Координатор має погодити новий час.',closed:'Звернення закрито. Підтвердити пропозицію неможливо.',superseded:'Умови змінилися. Оновіть список.',unavailable:'Не вдалося перевірити пропозицію. Оновіть список.'};
 field(card,'Погодження',texts[state]);
 if(!o||state==='unavailable')return;
 for(const [label,value] of quoteOfferFields(o))field(card,label,value);
 if(state==='accepted'){field(card,'Номер замовлення',o.booking_id);return;}
 if(state!=='offered')return;
 const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';label.append(check,document.createTextNode(' Погоджую ціну, час і склад робіт. Після підтвердження буде створено замовлення.'));card.append(label);
 const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.textContent='Підтвердити умови та замовлення';button.disabled=true;
 const info=document.createElement('p');info.setAttribute('role','status');card.append(button,info);let busy=false;
 check.addEventListener('change',()=>{button.disabled=busy||!check.checked;});
 button.onclick=async()=>{
  if(busy||!check.checked||version!==customerLoadVersion)return;
  if(quoteOfferState(quote)!=='offered'){info.textContent='Строк пропозиції минув. Оновіть список.';button.disabled=true;return;}
  busy=true;button.disabled=check.disabled=true;info.textContent='Підтверджуємо…';
  try{const {data,error}=await db.rpc('irbi_accept_quote',{p_offer:o.id});if(version!==customerLoadVersion)return;if(error)throw error;
   if(typeof data!=='string'||!data)throw Error('invalid_quote_receipt');
   button.hidden=check.hidden=true;info.textContent='Умови підтверджено. Номер замовлення: '+data+'. Оновіть історію для перегляду.';
   try{const {data:{user}}=await db.auth.getUser();if(version!==customerLoadVersion)return;if(user)await loadHistory(user.id);}catch{if(version===customerLoadVersion)info.textContent='Умови підтверджено. Номер замовлення: '+data+'. Історію не вдалося оновити; повторне підтвердження не потрібне.';}
  }catch(error){if(version!==customerLoadVersion)return;info.textContent=quoteAgreementErrors[error.message]||'Відповідь не отримано. Повторіть підтвердження цієї пропозиції: друге замовлення не створиться.';}
  finally{busy=false;check.disabled=false;button.disabled=!check.checked;}
 };
}

