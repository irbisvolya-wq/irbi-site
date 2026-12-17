import {recoverableInsert,restorePendingInsert} from "/recoverable-insert.js?v=20261202-1";
import {unitEconomics} from "/finance-math.js?v=20261119-1";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.95.0";
const db=createClient("https://xcfbzlyososeetbnrvhf.supabase.co","sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1");
const $=selector=>document.querySelector(selector);
const money=v=>new Intl.NumberFormat("uk-UA",{maximumFractionDigits:2}).format(Number(v||0));
let currentUser=null;
let monthlyRequest=0,financeRequest=0,journalRequest=0;
const monthlyMetrics=["monthJobs","monthSales","monthCash","monthDirect","monthFixed","monthResult","unitRevenue","unitDirect","unitContribution","unitOverhead","unitResult","unitMargin"];
const today=new Date();
const isoLocalDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
$("#month").value=isoLocalDate(today).slice(0,7);
$("#operatingDate").value=isoLocalDate(today);
function message(text){$("#message").textContent=text;}
function cell(tr,value){const td=document.createElement("td");td.textContent=String(value);tr.append(td);}
async function render(){
 const request=++financeRequest;++monthlyRequest;++journalRequest;
 currentUser=null;$("#content").classList.add("hide");
 for(const id of ["revenue","paid","costs","contribution",...monthlyMetrics])$("#"+id).textContent="—";
 for(const id of ["rows","booking","operatingRows","directExpenseRows"])$("#"+id).replaceChildren();
 const {data:{user},error:ue}=await db.auth.getUser();
 if(request!==financeRequest)return;
 if(ue||!user){message("Увійдіть через кабінет IRBI.");return;}
 const {data:profile,error:pe}=await db.from("profiles").select("role").eq("id",user.id).maybeSingle();
 if(request!==financeRequest)return;
 if(pe||profile?.role!=="admin"){message("Фінансова інформація доступна лише адміністратору IRBI.");return;}
 currentUser=user;
 const {data,error}=await db.from("irbi_booking_finance").select("booking_id,scheduled_at,status,booked_revenue,paid_revenue,material_cost,labor_cost,other_cost,planned_contribution,planned_margin_pct,missing_labor_amount,not_final").order("scheduled_at",{ascending:false}).limit(200);
 if(request!==financeRequest)return;
 $("#content").classList.remove("hide");
 if(error){$("#expenseForm").querySelector("button").disabled=true;message("Не вдалося отримати звіт. Оновіть фінанси.");return;}
 const orders=data||[];
 let revenue=0,paid=0,costs=0,contrib=0;
 $("#rows").replaceChildren();$("#booking").replaceChildren();
 for(const b of orders){
  const o=document.createElement("option");o.value=b.booking_id;o.textContent=b.booking_id.slice(0,8)+" · "+new Date(b.scheduled_at).toLocaleDateString("uk-UA");$("#booking").append(o);
  revenue+=Number(b.booked_revenue||0);paid+=Number(b.paid_revenue||0);
  costs+=Number(b.material_cost||0)+Number(b.labor_cost||0)+Number(b.other_cost||0);
  contrib+=Number(b.planned_contribution||0);
  const tr=document.createElement("tr");
  if(b.not_final||b.missing_labor_amount)tr.className="warn";
  [b.booking_id.slice(0,8),new Date(b.scheduled_at).toLocaleDateString("uk-UA"),b.status+(b.missing_labor_amount?" · зарплата не затверджена":""),money(b.booked_revenue),money(b.paid_revenue),money(b.material_cost),money(b.labor_cost),money(b.other_cost),money(b.planned_contribution),b.planned_margin_pct==null?"—":money(b.planned_margin_pct)+"%"].forEach(v=>cell(tr,v));
  $("#rows").append(tr);
 }
 $("#revenue").textContent=money(revenue);$("#paid").textContent=money(paid);
 $("#costs").textContent=money(costs);$("#contribution").textContent=money(contrib);
 message(orders.length?"Фінансовий звіт завантажено. Підсумки охоплюють лише показані замовлення.":"Замовлень поки немає.");
 await renderMonthly();
 if(request!==financeRequest)return;
 $("#expenseForm").querySelector("button").disabled=!orders.length;
 restoreExpenseDrafts();
}
async function renderMonthly(){
 const request=++monthlyRequest;
 const period=$("#month").value;
 for(const id of monthlyMetrics)$("#"+id).textContent="—";
 $("#monthWarning").textContent="Завантаження звіту…";
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)){
  $("#monthWarning").textContent="Оберіть місяць для звіту.";return;
 }
 let response;
 try{response=await db.from("irbi_monthly_finance").select("*").eq("month_start",period+"-01").maybeSingle();}
 catch{
  if(request!==monthlyRequest)return;
  $("#monthWarning").textContent="Не вдалося завантажити цей місяць. Оновіть фінанси.";return;
 }
 if(request!==monthlyRequest)return;
 const {data,error}=response;
 if(error){$("#monthWarning").textContent="Місячний звіт недоступний. Оновіть фінанси.";message("Місячний звіт недоступний: "+error.message);return;}
 if(!data){
  for(const id of monthlyMetrics)$("#"+id).textContent="Немає даних";
  $("#monthWarning").textContent="Звіт доступний за поточний місяць і 23 попередні.";
  await renderExpenseJournal().catch(()=>{$("#journalStatus").textContent="Не вдалося завантажити журнал. Оновіть сторінку.";});return;
 }
 const d=data;
 const unit=unitEconomics(data);
 for(const [id,key] of [["unitRevenue","averageRevenue"],["unitDirect","directPerJob"],["unitContribution","contributionPerJob"],["unitOverhead","overheadPerJob"],["unitResult","resultPerJob"],["unitMargin","margin"]]){
  const value=unit?.[key];$("#"+id).textContent=value==null?"Немає даних":money(value)+(key==="margin"?" %":" ₴")+(Number(d.incomplete_labor_jobs)>0?" · попередньо":"");
 }
 await renderExpenseJournal().catch(()=>{$("#journalStatus").textContent="Не вдалося завантажити журнал. Оновіть сторінку.";});
 if(request!==monthlyRequest)return;
 $("#monthJobs").textContent=Number(d.jobs_completed||0);
 $("#monthSales").textContent=money(d.sales_value);
 $("#monthCash").textContent=money(d.cash_received);
 const direct=Number(d.material_cost||0)+Number(d.labor_cost||0)+Number(d.direct_other_cost||0);
 $("#monthDirect").textContent=money(direct);
 $("#monthFixed").textContent=money(d.operating_cost);
 $("#monthResult").textContent=money(d.operating_result);
 $("#monthWarning").textContent=Number(d.incomplete_labor_jobs||0)>0
 ?"Увага: "+d.incomplete_labor_jobs+" завершених замовлень мають незавершені нарахування. Результат попередній."
 :"Підсумок не враховує невнесені витрати та платежі.";
}
$("#month").addEventListener("change",()=>renderMonthly().catch(e=>message(e.message)));
$("#operatingForm").addEventListener("submit",async e=>{
 e.preventDefault();if(!currentUser||e.currentTarget.querySelector("button").disabled)return;
 const btn=e.currentTarget.querySelector("button");
 const amount=Number($("#operatingAmount").value),description=$("#operatingDescription").value.trim();
 if(!Number.isFinite(amount)||amount<=0||description.length<3){message("Перевірте суму й опис витрати.");return;}
 btn.disabled=true;
 try{
 const {error}=await recoverableInsert(db,"operating_expenses",currentUser.id,{
 expense_date:$("#operatingDate").value,category:$("#operatingCategory").value,
 amount,description,recorded_by:currentUser.id
 });
 if(error){message("Не вдалося записати витрату: "+error.message);return;}
 $("#operatingAmount").value="";$("#operatingDescription").value="";
 try{await renderMonthly();message("Витрату бізнесу записано. Підсумки оновлено.");}
 catch{message("Витрату бізнесу записано. Оновіть сторінку для звіту; повторно витрату не вносьте.");}
 }catch{message("З’єднання перервано. Перед повторним внесенням перевірте журнал, щоб не записати витрату двічі.");}finally{btn.disabled=false;}
});
$("#expenseForm").addEventListener("submit",async e=>{
 e.preventDefault();
 if(!currentUser||e.currentTarget.querySelector("button").disabled)return;
 const button=e.currentTarget.querySelector("button");
 const amount=Number($("#amount").value),description=$("#description").value.trim();
 if(!Number.isFinite(amount)||amount<=0||description.length<3){message("Перевірте суму та пояснення.");return;}
 button.disabled=true;
 try{
 const {error}=await recoverableInsert(db,"booking_expenses",currentUser.id,{booking_id:$("#booking").value,category:$("#category").value,amount,description,recorded_by:currentUser.id});
 if(error){button.disabled=false;message("Не вдалося додати витрату: "+error.message);return;}
 $("#amount").value="";$("#description").value="";
 try{await render();message("Витрату замовлення записано.");}
 catch{message("Витрату замовлення записано. Оновіть сторінку для звіту; повторно витрату не вносьте.");}
 }catch{message("З’єднання перервано. Перевірте журнал перед повторним внесенням витрати.");}finally{button.disabled=false;}
});
const expenseCategories={rent:"Оренда",marketing:"Реклама",software:"Програмні сервіси",communications:"Зв’язок",administration:"Адміністративні",tax:"Податки",other:"Інше",transport:"Транспорт",equipment:"Використання обладнання"};
async function renderExpenseJournal(){
 const request=++journalRequest;
 const status=$("#journalStatus");status.textContent="Завантаження журналу…";
 const results=await Promise.all([
  db.from("operating_expenses").select("expense_date,category,amount,description").order("expense_date",{ascending:false}).limit(100),
  db.from("booking_expenses").select("booking_id,created_at,category,amount,description").order("created_at",{ascending:false}).limit(100)
 ]);
 if(request!==journalRequest||!currentUser)return;
 for(const [index,result] of results.entries()){
  const root=$(index===0?"#operatingRows":"#directExpenseRows");root.replaceChildren();
  if(result.error){const tr=document.createElement("tr");cell(tr,"Журнал недоступний. Оновіть сторінку.");root.append(tr);continue;}
  for(const entry of result.data||[]){const tr=document.createElement("tr");
   const when=index===0?entry.expense_date:new Date(entry.created_at).toLocaleString("uk-UA");
   [when,...(index===1?[entry.booking_id.slice(0,8)]:[]),expenseCategories[entry.category]||entry.category,money(entry.amount),entry.description].forEach(v=>cell(tr,v));root.append(tr);
  }
  if(!result.data?.length){const tr=document.createElement("tr");cell(tr,"Витрат ще не внесено.");root.append(tr);}
 }
 status.textContent=results.some(r=>r.error)?"Частину журналу не вдалося завантажити.":"У кожному журналі показано до 100 останніх записів за весь час. Місячні підсумки вище рахуються окремо за обраний місяць.";
}
$("#refreshFinance").addEventListener("click",async event=>{const button=event.currentTarget;if(button.disabled)return;button.disabled=true;try{await render();}catch{message("Не вдалося оновити звіт. Перевірте з’єднання.");}finally{button.disabled=false;}});
db.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"){++financeRequest;++monthlyRequest;++journalRequest;currentUser=null;$("#content").classList.add("hide");for(const id of ["rows","booking","operatingRows","directExpenseRows"])$("#"+id).replaceChildren();for(const id of ["revenue","paid","costs","contribution",...monthlyMetrics])$("#"+id).textContent="—";message("Увійдіть через кабінет IRBI.");}});
render().catch(()=>message("Не вдалося завантажити фінанси. Перевірте з’єднання."));
function restoreExpenseDrafts(){
 let restored=false;
 for(const [table,fields] of [["operating_expenses",{operatingDate:"expense_date",operatingCategory:"category",operatingAmount:"amount",operatingDescription:"description"}],["booking_expenses",{booking:"booking_id",category:"category",amount:"amount",description:"description"}]]){
  const payload=restorePendingInsert(table,currentUser.id);
  if(!payload)continue;
  for(const [field,key] of Object.entries(fields))$("#"+field).value=payload[key]??"";
  restored=true;
 }
 if(restored)message("Відновлено незавершену витрату. Повторіть збереження з тими самими даними для звірки.");
}
