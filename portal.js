import {readPhotoAttempt,savePhotoOnce} from "/recoverable-photo.js?v=20261219-2";
import {nextStep,readableError,issueCategories,issueStatuses,photoPurposes,mountConnectionNotice} from "/workplace-copy.js?v=20261217-1";
import {mountBookingChanges} from "/booking-changes.js?v=20261125-1";
import {mountBookingAmendments} from "/booking-amendments.js?v=20261227-3";
import {loadVisibleOrders} from "/order-list.js?v=20261125-2";
import {jobDetails} from "/job-details.js?v=20261219-6";
import {loadScheduleBookings} from "/schedule.js?v=20261119-1";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.95.0";
const supabase=createClient("https://xcfbzlyososeetbnrvhf.supabase.co","sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1",{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=s=>document.querySelector(s);
mountConnectionNotice();
const statusLabels={pending:"Очікує підтвердження",confirmed:"Підтверджено",assigned:"Призначено клінера",accepted:"Клінер прийняв",en_route:"Клінер у дорозі",arrived:"Клінер на місці",in_progress:"Виконується",completed:"Завершено",cancelled:"Скасовано",canceled:"Скасовано"};
let mode="login";
let recovering=false;
let visibleOrderLimit=50;
const focusedOrderId=new URLSearchParams(location.search).get("order");
const authReturnUrl=new URL("/portal.html",location.origin);
let nextRequest=new URLSearchParams(location.search).get("next");
try{if(!nextRequest)nextRequest=sessionStorage.getItem("irbi.auth.next");}catch{}
if(nextRequest==="/booking.html"||nextRequest?.startsWith("/booking.html?")){
 const requestUrl=new URL(nextRequest,location.origin);
 const requestLink=$("#customerRequestNav a");
 if(requestUrl.origin===location.origin&&requestUrl.pathname==="/booking.html"&&requestLink){
  requestLink.href=requestUrl.pathname+requestUrl.search;
  // Email redirects must match the exact URL configured in Supabase.
  try{sessionStorage.setItem("irbi.auth.next",requestLink.getAttribute("href"));}catch{}
  requestLink.textContent="Продовжити запит";
 }
}
function toggleMode(register){
 mode=register?"register":"login";
 $("#authTitle").textContent=register?"Створити акаунт IRBI":"Увійти в IRBI";
 $("#submitAuth").textContent=register?"Зареєструватися":"Увійти";
 $("#nameLabel").classList.toggle("hidden",!register);
 $("#phoneLabel").classList.toggle("hidden",!register);
 $("#fullName").required=register;
 $("#password").autocomplete=register?"new-password":"current-password";
 $("#authMessage").textContent="";
}
$("#showLogin").onclick=()=>toggleMode(false);
$("#showRegister").onclick=()=>toggleMode(true);
function emailForAuth(){
 const email=$("#email");
 if(email.value.trim()&&email.checkValidity())return email.value.trim();
 $("#authMessage").textContent="Введіть коректну електронну адресу.";
 email.focus();
 return null;
}
function authError(error){
 switch(error.code){
  case "email_not_confirmed":return "Підтвердьте електронну адресу. Якщо листа немає, надішліть його повторно.";
  case "invalid_credentials":return "Перевірте електронну адресу й пароль. Якщо ви ще не маєте акаунта, зареєструйтеся.";
  case "over_email_send_rate_limit":
  case "over_request_rate_limit":return "Забагато спроб. Зачекайте трохи й повторіть.";
  case "email_address_not_authorized":return "Зараз ми не можемо надіслати лист на цю адресу. Зверніться до підтримки IRBI.";
  case "weak_password":return "Оберіть надійніший пароль.";
  default:return "Не вдалося виконати дію. Спробуйте ще раз або зверніться до підтримки IRBI.";
 }
}
$("#resendConfirmation").onclick=async()=>{
 const email=emailForAuth();
 if(!email)return;
 const button=$("#resendConfirmation");
 button.disabled=true;
 $("#authMessage").textContent="Зачекайте, обробляємо запит…";
 try{
  const {error}=await supabase.auth.resend({type:"signup",email,options:{emailRedirectTo:authReturnUrl.href}});
  if(error)throw error;
  $("#authMessage").textContent="Якщо адреса очікує підтвердження, надішлемо лист. Перевірте вхідні та спам.";
 }catch(error){$("#authMessage").textContent=authError(error);}
 finally{button.disabled=false;}
};
$("#forgotPassword").onclick=async()=>{
 const email=$("#email").value.trim();
 if(!email||!$("#email").checkValidity()){
  $("#authMessage").textContent="Спочатку введіть електронну пошту.";$("#email").focus();return;
 }
 $("#forgotPassword").disabled=true;
 try{
  const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:authReturnUrl.href});
  if(error)throw error;
  $("#authMessage").textContent="Якщо адреса зареєстрована, надішлемо лист для відновлення пароля.";
 }catch(err){$("#authMessage").textContent=authError(err);}
 finally{$("#forgotPassword").disabled=false;}
};
$("#authForm").onsubmit=async e=>{
 e.preventDefault();
 const email=$("#email").value.trim(),password=$("#password").value,btn=$("#submitAuth");
 btn.disabled=true;$("#authMessage").textContent="Зачекайте, перевіряємо дані…";
 try{
  if(mode==="register"){
   const full_name=$("#fullName").value.trim();
   if(full_name.length<2){
    $("#authMessage").textContent="Вкажіть ім’я (щонайменше 2 символи).";
    $("#fullName").focus();
    return;
   }
   const {data,error}=await supabase.auth.signUp({
    email,password,
    options:{data:{full_name,phone:$("#phone").value.trim()||null},emailRedirectTo:authReturnUrl.href}
   });
   if(error)throw error;
   $("#authMessage").textContent=data.session?"Реєстрацію завершено.":"Перевірте пошту й підтвердьте адресу для входу.";
  }else{
   const {error}=await supabase.auth.signInWithPassword({email,password});
   if(error)throw error;
   $("#authMessage").textContent="Вхід виконано.";
  }
 }catch(err){$("#authMessage").textContent=authError(err);}
 finally{btn.disabled=false;}
};
$("#logout").onclick=async()=>{const {error}=await supabase.auth.signOut();if(error){$("#roleNotice").textContent=error.message;return;}location.replace("/portal.html");};
$("#resetForm").onsubmit=async e=>{
 e.preventDefault();
 const pass=$("#resetPassword").value,confirmPass=$("#resetConfirm").value,btn=$("#saveResetPassword");
 if(pass!==confirmPass){$("#resetMessage").textContent="Паролі не збігаються.";return;}
 if(pass.length<8){$("#resetMessage").textContent="Пароль повинен містити щонайменше 8 символів.";return;}
 btn.disabled=true;
 let passwordUpdated=false;
 try{
  const {error}=await supabase.auth.updateUser({password:pass});
  if(error)throw error;
  passwordUpdated=true;
  $("#resetPassword").value="";
  $("#resetConfirm").value="";
  const {error:signOutError}=await supabase.auth.signOut();
  if(signOutError)throw signOutError;
  recovering=false;
  $("#resetPanel").classList.add("hidden");
  $("#resetMessage").textContent="";
  $("#authPanel").classList.remove("hidden");
  $("#authMessage").textContent="Пароль оновлено. Увійдіть з новим паролем.";
 }catch(error){
  $("#resetMessage").textContent=passwordUpdated
   ?"Пароль оновлено, але вихід не завершено. Перезавантажте сторінку."
   :authError(error);
 }finally{btn.disabled=false;}
};
supabase.auth.onAuthStateChange((event)=>{
 if(event==="PASSWORD_RECOVERY"){
  recovering=true;
  $("#resetPanel").classList.remove("hidden");
  $("#authPanel").classList.add("hidden");
  $("#dashboard").classList.add("hidden");
  $("#resetPassword").focus();
 }
});
let dashboardVersion=0;
let rendering=false,renderQueued=false;
async function render(){
 if(rendering){renderQueued=true;return;}
 rendering=true;
 try{await renderDashboard();}
 catch{ $("#ordersStatus").textContent="Не вдалося оновити кабінет. Перевірте з’єднання та повторіть спробу."; }
 finally{rendering=false;if(renderQueued){renderQueued=false;return render();}}
}
async function renderDashboard(){const version=++dashboardVersion;const {data:{user},error:authError}=await supabase.auth.getUser();if(version!==dashboardVersion)return;if(authError){$("#dashboard").classList.add("hidden");$("#authPanel").classList.remove("hidden");$("#authMessage").textContent="Не вдалося перевірити сесію. Повторіть вхід або оновіть сторінку.";return;}$("#authPanel").classList.toggle("hidden",!!user);$("#dashboard").classList.toggle("hidden",!user||recovering);$("#resetPanel").classList.toggle("hidden",!recovering);if(recovering){$("#authPanel").classList.add("hidden");return;}if(!user)return;const {data:profile,error:profileError}=await supabase.from("profiles").select("id,full_name,role").eq("id",user.id).maybeSingle();if(version!==dashboardVersion)return;if(profileError){$("#staffNav").classList.add("hidden");$("#customerRequestNav").classList.add("hidden");$("#ordersBody").replaceChildren();panel.replaceChildren();$("#accountInfo").textContent="";$("#roleNotice").textContent="Помилка перевірки ролі. Оновіть замовлення або зверніться до підтримки.";return;}const role=["customer","cleaner","dispatcher","admin"].includes(profile?.role)?profile.role:"customer";$("#staffNav").classList.toggle("hidden",role==="customer");$("#messagesLink").classList.toggle("hidden",!["admin","dispatcher"].includes(role));$("#attentionLink").classList.toggle("hidden",!["admin","dispatcher"].includes(role));$("#leadsLink").classList.toggle("hidden",!["admin","dispatcher"].includes(role));$("#customerRequestNav").classList.toggle("hidden",role!=="customer");
$("#earningsLink").classList.toggle("hidden",role!=="cleaner");
$("#staffManagementLink").classList.toggle("hidden",role!=="admin");
$("#financeManagementLink").classList.toggle("hidden",role!=="admin");
$("#integrationStatusLink").classList.toggle("hidden",role!=="admin");
$("#dashboardTitle").textContent=role==="admin"?"Панель адміністратора":role==="dispatcher"?"Панель координатора":role==="cleaner"?"Кабінет клінера":"Кабінет клієнта";$("#accountInfo").textContent=(profile?.full_name||user.email)+" · "+user.email;$("#roleNotice").textContent=role==="admin"||role==="dispatcher"?"Керуйте робочими замовленнями та графіком. Фінанси й персонал доступні лише адміністратору.":role==="cleaner"?"Тут ваші призначені роботи, статуси та чек-листи.":"Тут можна надіслати запит на прибирання. Час і остаточну ціну підтвердить команда IRBI.";$("#ordersTitle").textContent=role==="cleaner"?"Призначені замовлення":role==="admin"||role==="dispatcher"?"Замовлення компанії":"Мої замовлення";$("#ordersStatus").textContent="Завантаження…";$("#ordersBody").replaceChildren();panel.replaceChildren();let orders,hasMore;try{({orders,hasMore}=await loadVisibleOrders(supabase,role,user.id,visibleOrderLimit,focusedOrderId));}catch{$("#ordersStatus").textContent="Немає доступу до даних або помилка завантаження.";return;}if(version!==dashboardVersion)return;$("#ordersBody").replaceChildren();for(const order of orders||[]){const tr=document.createElement("tr");for(const item of [order.id.slice(0,8),order.scheduled_at?new Date(order.scheduled_at).toLocaleString("uk-UA"):"—",(statusLabels[order.status]||order.status),order.total==null?"—":order.total+" ₴"]){const td=document.createElement("td");td.textContent=item;tr.append(td);}$("#ordersBody").append(tr);}$("#ordersStatus").textContent=orders?.length?(focusedOrderId?"Показано обране замовлення.":""):(focusedOrderId?"Замовлення не знайдено або немає доступу.":"Поки немає замовлень.");document.querySelector("#allOrdersLink")?.remove();if(focusedOrderId){const all=document.createElement("a");all.id="allOrdersLink";all.className="btn btn-secondary";all.href="/portal.html";all.textContent="Усі замовлення";$("#ordersStatus").after(all);}document.querySelector("#moreOrders")?.remove();if(hasMore){const more=document.createElement("button");more.id="moreOrders";more.type="button";more.className="btn btn-secondary";more.textContent="Показати ще 50 замовлень";more.onclick=async()=>{if(more.disabled)return;more.disabled=true;visibleOrderLimit+=50;try{await render();}catch{$("#ordersStatus").textContent="Не вдалося завантажити замовлення. Повторіть спробу.";}finally{more.disabled=false;}};$("#ordersStatus").after(more);}if(role!=="customer") {const staged=document.createElement("div");await staffPanel(role,user,orders||[],staged);if(version===dashboardVersion)panel.replaceChildren(staged);}}
const panel=document.createElement("div");panel.className="portal-card";panel.id="staffPanel";$("#dashboard").append(panel);
const refreshOrders=document.createElement("button");refreshOrders.type="button";refreshOrders.className="btn btn-secondary";refreshOrders.textContent="Оновити замовлення";$("#ordersStatus").before(refreshOrders);
refreshOrders.onclick=async()=>{if(refreshOrders.disabled)return;refreshOrders.disabled=true;try{await render();}finally{refreshOrders.disabled=false;}};
supabase.auth.onAuthStateChange((event)=>{
 if(event==='SIGNED_OUT'){++dashboardVersion;$("#dashboard").classList.add("hidden");$("#ordersBody").replaceChildren();panel.replaceChildren();$("#accountInfo").textContent="";$("#authPanel").classList.remove("hidden");}
 if(event!=="TOKEN_REFRESHED")setTimeout(()=>void render(),0);
});
const statusNext={assigned:["accept","Прийняти"],accepted:["depart","Виїхав"],en_route:["arrive","На місці"],arrived:["start","Почати"],in_progress:["finish","Завершити"]};
async function staffPanel(role,user,orders,panel){
 panel.replaceChildren();panel.classList.remove("hidden");
 const h=document.createElement("h2");h.textContent=role==="cleaner"?"Завдання клінера":"Координація замовлень";panel.append(h);await renderSchedule(role,user,orders,panel);
 let cleaners=[];if(role!=="cleaner"){const r=await supabase.from("profiles").select("id,full_name").eq("role","cleaner");cleaners=r.data||[];}
 if(!orders.length){const p=document.createElement("p");p.textContent=role==="cleaner"?"Вам ще не призначено замовлень. Перевірте свій графік нижче та оновіть замовлення пізніше.":"Робочих замовлень поки немає. Попередні контакти доступні в розділі «Попередні звернення».";panel.append(p);}
 for(const b of orders){
 const block=document.createElement("div");block.style.cssText="border:1px solid #ddd;padding:15px;margin:10px 0;border-radius:10px";
 const title=document.createElement("h3");title.textContent=b.id.slice(0,8)+" · "+(statusLabels[b.status]||b.status);block.append(title);if(["pending","confirmed"].includes(b.status)&&b.scheduled_at&&new Date(b.scheduled_at)<new Date()){const overdue=document.createElement("p");overdue.className="notice";overdue.setAttribute("role","status");overdue.textContent="Потрібна увага: бажаний час заявки вже минув. Узгодьте з клієнтом новий час перед підтвердженням.";block.append(overdue);}
 const nextHint=document.createElement("p");nextHint.className="notice";nextHint.textContent=nextStep(role,b.status);block.append(nextHint);
 const detail=document.createElement("div");detail.className="notice";detail.style.overflowWrap="anywhere";
const fields=jobDetails(b,role);for(const [key,value] of fields){const row=document.createElement("p");row.style.margin="4px 0";const strong=document.createElement("strong");strong.textContent=key+": ";row.append(strong,document.createTextNode(String(value)));detail.append(row);}block.append(detail);
const info=document.createElement("p");info.setAttribute("role","status");block.append(info);
 if(["admin","dispatcher"].includes(role)&&b.status==="pending"&&!b.assigned_cleaner_id){
  const prepare=document.createElement("button");prepare.type="button";prepare.className="btn btn-secondary";prepare.textContent="Узгодити час і вартість";prepare.onclick=()=>showRequestConfirmation(b,block,info);block.append(prepare);
 }
 if(role!=="cleaner"&&b.status==="confirmed"&&!b.assigned_cleaner_id){
 const select=document.createElement("select");for(const c of cleaners){const o=document.createElement("option");o.value=c.id;o.textContent=c.full_name||c.id.slice(0,8);select.append(o);}if(b.assigned_cleaner_id)select.value=b.assigned_cleaner_id;
 const assign=document.createElement("button");assign.className="btn btn-secondary";assign.textContent="Призначити";assign.disabled=!cleaners.length||!b.duration_minutes||b.status==="pending";assign.onclick=()=>action(b.id,"assign",select.value,info);select.setAttribute("aria-label","Виконавець замовлення "+b.id.slice(0,8));block.append(select,assign);if(!cleaners.length){const message=document.createElement("p");message.textContent="Немає доступних профілів клінерів. Адміністратор має додати виконавця в розділі «Персонал і виплати».";block.append(message);}else if(!b.duration_minutes){const message=document.createElement("p");message.textContent="Спочатку задайте планову тривалість через «Узгодити час і вартість».";block.append(message);}
 }
 const next=statusNext[b.status];if(next){const btn=document.createElement("button");btn.className="btn btn-primary";btn.textContent=next[1];btn.onclick=()=>action(b.id,next[0],null,info);block.append(btn);}
 if(role!=="cleaner"&&b.status==="confirmed"&&!b.assigned_cleaner_id){
 const featureButton=document.createElement("button");featureButton.className="btn btn-secondary";featureButton.textContent="Налаштувати об’єкт";featureButton.style.margin="8px";featureButton.onclick=()=>showFeatures(b,block,info);block.append(featureButton);
 }
 if(role!=="cleaner"){const consent=document.createElement("button");consent.className="btn btn-secondary";consent.style.margin="8px";consent.textContent=b.photo_consent?"Скасувати згоду на фото":"Зафіксувати згоду на фото";consent.onclick=async()=>{if(!confirm(b.photo_consent?"Клієнт відкликав згоду на подальшу фотофіксацію?":"Ви отримали явну згоду клієнта на фотофіксацію об'єкта?"))return;const {error}=await supabase.rpc("irbi_photo_consent",{p_booking:b.id,p_consent:!b.photo_consent});if(error)info.textContent=readableError(error);else await render();};block.append(consent);}
 const photos=document.createElement("button");photos.className="btn btn-secondary";photos.style.margin="8px";photos.textContent="Фото";photos.onclick=()=>showPhotos(b,block,info,role);block.append(photos);
 const review=document.createElement("button");review.className="btn btn-secondary";review.style.margin="8px";review.textContent="Інциденти";review.onclick=()=>showIssues(b.id,role,block,info);block.append(review);
 const issueButton=document.createElement("button");issueButton.className="btn btn-secondary";issueButton.textContent="Повідомити про проблему";issueButton.style.margin="8px";issueButton.onclick=()=>showIssue(b.id,block,info);block.append(issueButton);
 const checklist=document.createElement("button");checklist.className="btn btn-secondary";checklist.textContent="Чек-лист";checklist.style.margin="8px";checklist.onclick=()=>showChecklist(b.id,block,info);block.append(checklist);
 mountBookingChanges({db:supabase,booking:b,role,userId:user.id,cleaners,block,refresh:render});
 const amendmentVersion=dashboardVersion;
 const amendmentPanel=mountBookingAmendments({db:supabase,booking:b,role,userId:user.id,block,refresh:render,isCurrent:()=>amendmentVersion===dashboardVersion});
 panel.append(block);
 if(focusedOrderId===b.id&&new URLSearchParams(location.search).get("view")==="issues")await showIssues(b.id,role,block,info);
 if(focusedOrderId===b.id&&new URLSearchParams(location.search).get("view")==="amendments"&&amendmentPanel){amendmentPanel.section.open=true;await amendmentPanel.load();}
 }
}
const pendingActions=new Set();
async function action(id,kind,cleaner,info){
 if(pendingActions.has(id))return;
 pendingActions.add(id);info.textContent="Зберігаємо…";
 try{
  const {error}=await supabase.rpc("irbi_staff_action",{p_booking:id,p_action:kind,p_cleaner:cleaner,p_note:null});
  if(error){const known={cleaner_unavailable:"Клінер позначив цей час як недоступний.",duration_required_for_assignment:"Спочатку погодьте тривалість прибирання.",required_checklist_incomplete:"Завершіть обов’язкові пункти чек-листа.",amendment_pending:"Клієнт ще не відповів на пропозицію змін. Дочекайтеся рішення або попросіть координатора відкликати пропозицію.",invalid_transition:"Статус уже змінився. Оновіть сторінку.",not_assigned:"Це замовлення вам не призначено."};info.textContent=error.code==='23P01'?"На цей час у клінера вже є замовлення.":known[error.message]||"Не вдалося виконати дію. Оновіть замовлення й перевірте його стан.";return;}
  info.textContent="Дію збережено.";
  try{await render();}catch{info.textContent="Дію збережено. Оновіть сторінку для перевірки нового стану.";}
 }catch{info.textContent="Збереження не підтверджено. Перевірте актуальний статус перед повторною дією.";}
 finally{pendingActions.delete(id);}
}
async function showChecklist(id,block,info){
 const prev=block.querySelector(".items");if(prev){prev.remove();return;}
 const holder=document.createElement("div");holder.className="items";holder.style.marginTop="12px";block.append(holder);
 const {data,error}=await supabase.from("booking_checklist_items").select("id,section,label,is_done,is_required,resolution,resolution_reason").eq("booking_id",id).order("sort_order");
 if(error){info.textContent=readableError(error);holder.remove();return;}
 if(!data?.length){holder.textContent="Чек-лист ще не сформовано. Виберіть тип послуги та призначте клінера.";return;}
 const completed=data.filter(x=>x.resolution!=="pending").length;
 const summary=document.createElement("p");summary.textContent="Опрацьовано "+completed+" із "+data.length+" пунктів";holder.append(summary);
 for(const item of data){
 const row=document.createElement("div");row.style.cssText="border-bottom:1px solid #eee;padding:9px 0";
 const label=document.createElement("div");label.textContent=(item.is_required?"* ":"")+item.section+" — "+item.label;row.append(label);
 const select=document.createElement("select");select.style.cssText="padding:8px;max-width:100%";
 for(const [value,text] of [["pending","Не опрацьовано"],["done","Виконано"],["not_applicable","Не застосовується"],["not_done","Не виконано"]]){const opt=document.createElement("option");opt.value=value;opt.textContent=text;select.append(opt);}
 select.value=item.resolution||"pending";
 const reason=document.createElement("input");reason.type="text";reason.placeholder="Причина (обов’язково для винятків)";reason.maxLength=500;reason.value=item.resolution_reason||"";reason.style.cssText="padding:8px;width:100%;margin-top:5px";reason.hidden=!["not_applicable","not_done"].includes(select.value);
 select.onchange=()=>{reason.hidden=!["not_applicable","not_done"].includes(select.value);};
 const btn=document.createElement("button");btn.className="btn btn-secondary";btn.textContent="Зберегти пункт";btn.style.margin="5px";btn.onclick=async()=>{
  if(select.value==="pending"){info.textContent="Оберіть результат роботи.";return;}
  btn.disabled=true;const {error}=await supabase.rpc("irbi_checklist_resolve",{p_item:item.id,p_resolution:select.value,p_reason:reason.value.trim()||null});
  if(error){info.textContent=readableError(error);}else{info.textContent="Пункт збережено.";holder.remove();await showChecklist(id,block,info);}
  btn.disabled=false;
 };
 row.append(select,reason,btn);holder.append(row);
 }
}

const featureLabels={dishwasher:"Посудомийна машина",microwave:"Мікрохвильова піч",oven:"Духовка",fridge:"Холодильник",hood:"Витяжка",radiator:"Радіатори",carpet:"Килими",soft_furniture:"М’які меблі",balcony:"Балкон / лоджія"};
function showFeatures(booking,block,info){
 const existing=block.querySelector(".features-panel");if(existing){existing.remove();return;}
 const container=document.createElement("div");container.className="features-panel notice";
 const title=document.createElement("h4");title.textContent="Особливості об’єкта";container.append(title);
 const note=document.createElement("p");note.textContent="Позначте лише перевірені дані: невідомі характеристики залишайте без змін. Відсутні елементи не потраплять у новий чек-лист.";container.append(note);
 const fields={};
 for(const [key,label] of Object.entries(featureLabels)){
 const wrap=document.createElement("label");wrap.style.cssText="display:block;margin:6px 0";wrap.textContent=label+": ";
 const select=document.createElement("select");for(const [value,text] of [["unknown","Не визначено"],["true","Є"],["false","Немає"]]){const opt=document.createElement("option");opt.value=value;opt.textContent=text;select.append(opt);}
 const current=booking.cleaning_features?.[key];select.value=current===true?"true":current===false?"false":"unknown";fields[key]=select;wrap.append(select);container.append(wrap);
 }
 const save=document.createElement("button");save.className="btn btn-primary";save.textContent="Зберегти характеристики";save.onclick=async()=>{
 const features={};for(const [key,select] of Object.entries(fields)){if(select.value!=="unknown")features[key]=select.value==="true";}
 save.disabled=true;const {error}=await supabase.rpc("irbi_staff_set_features",{p_booking:booking.id,p_features:features});if(error){info.textContent=readableError(error);}else{info.textContent="Характеристики збережено.";await render();}save.disabled=false;
 };container.append(save);block.append(container);
}
function showIssue(bookingId,block,info){
 const existing=block.querySelector(".issue-panel");if(existing){existing.remove();return;}
 const holder=document.createElement("div");holder.className="issue-panel notice";
 const h=document.createElement("h4");h.textContent="Нове повідомлення про проблему";holder.append(h);
 const select=document.createElement("select");
 for(const [v,t] of [["damage","Пошкодження майна"],["access","Немає доступу"],["quality","Питання якості"],["safety","Небезпека"],["delay","Затримка"],["other","Інше"]]){const o=document.createElement("option");o.value=v;o.textContent=t;select.append(o);}holder.append(select);
 const description=document.createElement("textarea");description.rows=3;description.maxLength=2000;description.placeholder="Опишіть, що сталося (мінімум 8 символів)";description.style.cssText="display:block;width:100%;margin:10px 0";holder.append(description);
 const btn=document.createElement("button");btn.className="btn btn-primary";btn.textContent="Передати координатору";btn.onclick=async()=>{
 btn.disabled=true;const {error}=await supabase.rpc("irbi_report_issue",{p_booking:bookingId,p_category:select.value,p_description:description.value.trim()});
 if(error){info.textContent=readableError(error);btn.disabled=false;}else{info.textContent="Повідомлення збережено.";holder.remove();}
 };holder.append(btn);block.append(holder);
}

async function showPhotos(b,block,info,role){
 const old=block.querySelector(".photos-panel");if(old){old.remove();return;}
 const container=document.createElement("div");container.className="photos-panel notice";block.append(container);
 const title=document.createElement("h4");title.textContent="Фото замовлення";container.append(title);
 if(!b.photo_consent){const p=document.createElement("p");p.textContent="Фотозйомка вимкнена: необхідна згода клієнта.";container.append(p);return;}
 const {data:list,error}=await supabase.from("booking_photos").select("id,object_path,caption,purpose").eq("booking_id",b.id).order("created_at",{ascending:false});
 if(error){info.textContent=readableError(error);return;}
 for(const photo of list||[]){const item=document.createElement("div");item.style.margin="8px";const btn=document.createElement("button");btn.className="btn btn-secondary";btn.textContent="Переглянути: "+(photoPurposes[photo.purpose]||"Фото");btn.onclick=async()=>{const {data,error}=await supabase.storage.from("irbi-job-photos").createSignedUrl(photo.object_path,60);if(error){info.textContent=readableError(error);return;}window.open(data.signedUrl,"_blank","noopener,noreferrer");};item.append(btn);container.append(item);}
 if(!list?.length){const empty=document.createElement("p");empty.textContent="Фото до цього замовлення ще не додано.";container.append(empty);}
 if(role!=="cleaner"||!["arrived","in_progress"].includes(b.status)){const hint=document.createElement("p");hint.textContent="Завантаження доступне призначеному клінеру на етапі «На місці» або «Виконується». Тут можна переглядати вже додані фото.";container.append(hint);return;}
 const file=document.createElement("input");file.type="file";file.setAttribute("aria-label","Фото замовлення");file.accept="image/jpeg,image/png,image/webp";container.append(file);
 const kind=document.createElement("select");for(const [v,t] of [["before","До"],["after","Після"],["issue","Проблема"],["other","Інше"]]){const o=document.createElement("option");o.value=v;o.textContent=t;kind.append(o);}container.append(kind);
 const caption=document.createElement("input");caption.placeholder="Короткий опис";caption.maxLength=500;container.append(caption);
 let photoUser;
 try{const auth=await supabase.auth.getUser();if(auth.error||!auth.data.user)throw Error('session');photoUser=auth.data.user.id;}catch{info.textContent="Увійдіть повторно, щоб завантажити фото.";return;}
 kind.setAttribute("aria-label","Тип фото");caption.setAttribute("aria-label","Опис фото");
 const send=document.createElement("button");send.type="button";send.className="btn btn-primary";
 function restorePhoto(){
  try{const pending=readPhotoAttempt(photoUser,b.id);send.textContent=pending?"Відновити збереження фото":"Завантажити фото";
   kind.disabled=caption.disabled=!!pending;
   if(pending){kind.value=pending.purpose;caption.value=pending.caption;info.textContent="Є незавершене фото: "+pending.name+". Натисніть «Відновити збереження фото». Якщо файл не встиг завантажитися, оберіть той самий файл.";}
  }catch{send.disabled=true;info.textContent="Не вдалося прочитати незавершене фото. Зверніться до координатора перед новою спробою.";}
 }
 restorePhoto();
 send.onclick=async()=>{
  if(send.disabled)return;
  send.disabled=true;file.disabled=true;kind.disabled=true;caption.disabled=true;
  info.textContent="Зберігаємо фото. Не закривайте сторінку…";
  let saved=false;
  try{await savePhotoOnce(supabase,photoUser,b.id,file.files?.[0],kind.value,caption.value);saved=true;}
  catch(error){info.textContent=error.message==='photo_reselect_required'?"Оберіть той самий файл для відновлення завантаження.":readableError(error,"Збереження не підтверджено. Повторіть відновлення — номер фото залишиться тим самим.");}
  finally{send.disabled=false;file.disabled=false;}
  if(saved){info.textContent="Фото збережено.";container.remove();try{await showPhotos(b,block,info,role);}catch{info.textContent="Фото збережено. Оновіть список фотографій.";}}
  else {const status=info.textContent;restorePhoto();info.textContent=status;}
 };container.append(send);
}
async function showIssues(bookingId,role,block,info){
 const old=block.querySelector(".review-panel");if(old){old.remove();return;}
 const container=document.createElement("div");container.className="review-panel notice";block.append(container);
 const h=document.createElement("h4");h.textContent="Звернення за замовленням";container.append(h);
 const {data,error}=await supabase.from("booking_issues").select("id,category,description,status,resolution_kind,resolution_note").eq("booking_id",bookingId).order("created_at",{ascending:false});
 if(error){container.textContent=readableError(error);return;}
 if(!data?.length){const t=document.createElement("p");t.textContent="Поки немає зареєстрованих проблем.";container.append(t);}
 for(const issue of data||[]){
 const item=document.createElement("div");item.style.cssText="padding:10px;border-bottom:1px solid #ddd";
 const title=document.createElement("strong");title.textContent=(issueCategories[issue.category]||"Інше")+" · "+(issueStatuses[issue.status]||"Оновіть дані");item.append(title);
 const description=document.createElement("p");description.textContent=issue.description;item.append(description);
 if(issue.resolution_note){const note=document.createElement("p");note.textContent="Рішення: "+issue.resolution_note;item.append(note);}
 if(role==="dispatcher"||role==="admin"){
 const target=issue.status==="open"?"in_review":issue.status==="in_review"?"resolved":issue.status==="resolved"?"closed":null;
 if(target){const type=document.createElement("select");for(const [v,t] of [["reclean","Повторне прибирання"],["partial_refund","Часткове повернення"],["discount","Знижка"],["no_compensation","Без компенсації"],["other","Інше"]]){const o=document.createElement("option");o.value=v;o.textContent=t;type.append(o);}
 const reason=document.createElement("textarea");reason.placeholder="Обґрунтування рішення";reason.rows=2;
 if(target==="resolved")item.append(type,reason);
 const button=document.createElement("button");button.className="btn btn-secondary";button.textContent=target==="in_review"?"Взяти в роботу":target==="resolved"?"Зафіксувати рішення":"Закрити";button.onclick=async()=>{button.disabled=true;const {error}=await supabase.rpc("irbi_review_issue",{p_issue:issue.id,p_status:target,p_resolution:target==="resolved"?type.value:null,p_note:target==="resolved"?reason.value:null});if(error){info.textContent=readableError(error);button.disabled=false;}else{container.remove();await showIssues(bookingId,role,block,info);}};item.append(button);}
 }
 container.append(item);
 }
}

async function renderSchedule(role,user,orders,root){
 const box=document.createElement("section");box.className="notice";root.append(box);
 const h=document.createElement("h3");h.textContent="Календар та завантаження";box.append(h);
 const date=new Date();const from=new Date(date.getFullYear(),date.getMonth(),date.getDate());const until=new Date(from);until.setDate(until.getDate()+14);
 const staff=role==="cleaner"?[{id:user.id,full_name:"Мій графік"}]:(await supabase.from("profiles").select("id,full_name").eq("role","cleaner")).data||[];
 const {data:shifts,error}=await supabase.from("cleaner_availability").select("cleaner_id,starts_at,ends_at,availability_type,note").gte("ends_at",from.toISOString()).lt("starts_at",until.toISOString());
 if(error){const msg=document.createElement("p");msg.textContent="Графік недоступний: "+error.message;box.append(msg);}
 let events=[];
 let bookingsUnavailable=false;
 try{events=await loadScheduleBookings(supabase,role,user.id,from,until);}
 catch{bookingsUnavailable=true;const msg=document.createElement("p");msg.setAttribute("role","status");msg.textContent="Замовлення календаря не завантажено. Оновіть сторінку перед призначенням клінера.";box.append(msg);}
 const table=document.createElement("table");table.className="portal-table";
 const head=document.createElement("thead");const hr=document.createElement("tr");for(const name of ["Дата / час","Клінер","Подія"]){const c=document.createElement("th");c.textContent=name;hr.append(c);}head.append(hr);table.append(head);
 const tbody=document.createElement("tbody");const records=[];
 for(const order of events){records.push({time:order.scheduled_at,person:staff.find(x=>x.id===order.assigned_cleaner_id)?.full_name||"Не призначено",label:"Прибирання "+order.id.slice(0,8)+" · "+(statusLabels[order.status]||order.status)+(order.duration_minutes?" · "+order.duration_minutes+" хв":"")});}
 for(const shift of shifts||[]){if(role==="cleaner"&&shift.cleaner_id!==user.id)continue;records.push({time:shift.starts_at,person:staff.find(x=>x.id===shift.cleaner_id)?.full_name||"Клінер",label:(shift.availability_type==="unavailable"?"Недоступний":"Доступний")+" до "+new Date(shift.ends_at).toLocaleString("uk-UA")});}
 records.sort((a,b)=>new Date(a.time)-new Date(b.time));
 for(const event of records){const tr=document.createElement("tr");for(const text of [new Date(event.time).toLocaleString("uk-UA"),event.person,event.label]){const td=document.createElement("td");td.textContent=text;tr.append(td);}tbody.append(tr);}table.append(tbody);box.append(table);
 if(!records.length&&!error&&!bookingsUnavailable){const p=document.createElement("p");p.textContent="На найближчі 14 днів записів немає.";box.append(p);}
 if(role==="cleaner"){
 const form=document.createElement("form");form.style.marginTop="14px";
 const start=document.createElement("input");start.type="datetime-local";start.required=true;
 const end=document.createElement("input");end.type="datetime-local";end.required=true;
 const kind=document.createElement("select");for(const [v,t] of [["available","Можу працювати"],["unavailable","Недоступний"]]){const op=document.createElement("option");op.value=v;op.textContent=t;kind.append(op);}
 const note=document.createElement("input");note.placeholder="Примітка";note.maxLength=300;
 const submit=document.createElement("button");submit.type="submit";submit.className="btn btn-primary";submit.textContent="Додати до графіка";
 const feedback=document.createElement("p");feedback.setAttribute("role","status");
 for(const [label,input] of [["З",start],["До",end],["Стан",kind],["Примітка",note]]){const wrap=document.createElement("label");wrap.style.cssText="display:block;margin:8px 0";wrap.textContent=label+": ";wrap.append(input);form.append(wrap);}
 form.append(submit,feedback);form.onsubmit=async e=>{e.preventDefault();if(submit.disabled)return;const a=new Date(start.value),b=new Date(end.value);if(!(b>a)){feedback.textContent="Перевірте інтервал.";return;}submit.disabled=true;feedback.textContent="Зберігаємо…";try{const {error}=await supabase.rpc("irbi_set_shift",{p_start:a.toISOString(),p_end:b.toISOString(),p_type:kind.value,p_note:note.value});if(error)throw error;feedback.textContent="Графік збережено.";await render();}catch{feedback.textContent="Не вдалося підтвердити збереження. Оновіть графік перед повторною спробою.";}finally{submit.disabled=false;}};box.append(form);
 }
}

function showRequestConfirmation(booking,block,info){
 const old=block.querySelector(".confirmation-panel");if(old){old.remove();return;}
 const form=document.createElement("form");form.className="confirmation-panel notice";
 const heading=document.createElement("h4");heading.textContent="Підтвердження заявки";form.append(heading);
 const hint=document.createElement("p");hint.textContent="Спочатку погодьте параметри з клієнтом. Після збереження заявка стане підтвердженою. Час вказано у часовому поясі вашого пристрою: "+Intl.DateTimeFormat().resolvedOptions().timeZone;form.append(hint);
 const date=document.createElement("input");date.type="datetime-local";date.required=true;
 const localDate=value=>{const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
 date.value=localDate(booking.scheduled_at);date.min=localDate(Date.now()+60000);
 const duration=document.createElement("input");duration.type="number";duration.min="15";duration.max="1440";duration.step="1";duration.required=true;duration.value=booking.duration_minutes||"";
 const total=document.createElement("input");total.type="number";total.min="0";total.max="1000000";total.step="0.01";total.required=true;total.value=booking.total??"";
 for(const [text,input] of [["Дата та час",date],["Тривалість, хвилин",duration],["Погоджена вартість, ₴",total]]){const label=document.createElement("label");label.textContent=text;label.append(input);form.append(label);}
 const agreement=document.createElement("input");agreement.type="checkbox";agreement.required=true;agreement.style.width="auto";
 const label=document.createElement("label");label.append(agreement,document.createTextNode(" Час і вартість погоджено з клієнтом"));form.append(label);
 const save=document.createElement("button");save.type="submit";save.className="btn btn-primary";save.textContent="Зберегти та підтвердити";
 const feedback=document.createElement("p");feedback.setAttribute("role","status");form.append(save,feedback);block.append(form);
 form.onsubmit=async event=>{
  event.preventDefault();if(save.disabled||!form.reportValidity())return;
  const when=new Date(date.value);if(!Number.isFinite(when.getTime())||when.getTime()<=Date.now()){feedback.textContent="Оберіть майбутню дату та час.";return;}
  save.disabled=true;feedback.textContent="Зберігаємо…";
  try{
   const {error}=await supabase.rpc("irbi_staff_confirm_request",{p_booking:booking.id,p_scheduled_at:when.toISOString(),p_duration_minutes:Number(duration.value),p_total:Number(total.value),p_expected_updated_at:booking.updated_at});
   if(error)throw error;
   info.textContent="Параметри погоджено. Заявку підтверджено.";await render();
  }catch(error){
   const messages={booking_changed:"Заявку вже змінено. Оновіть сторінку та перевірте параметри.",booking_locked:"Заявку вже призначено або закрито. Оновіть сторінку.",staff_required:"Підтвердження доступне лише координатору або адміністратору.",future_schedule_required:"Оберіть майбутню дату та час.",invalid_duration:"Вкажіть тривалість від 15 до 1440 хвилин.",invalid_total:"Перевірте погоджену вартість (до двох знаків після коми)."};
   feedback.textContent=messages[error.message]||"Не вдалося зберегти. Перевірте з’єднання та повторіть спробу.";
  }finally{save.disabled=false;}
 };
}

// Initialize only after all module declarations are ready.
void render();

