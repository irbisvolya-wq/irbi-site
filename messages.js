import {sendMessageOnce,readMessageDraft,saveMessageDraft} from "/recoverable-message.js?v=20261219-2";
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.95.0";
const db=createClient("https://xcfbzlyososeetbnrvhf.supabase.co","sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1");
const $=s=>document.querySelector(s);
const info=t=>$("#status").textContent=t;
let orders=[];
let refreshVersion=0;
let sending=false;
let currentUser=null,loadVersion=0;
const drafts=new Map();
function option(id,label){const el=document.createElement("option");el.value=id;el.textContent=label;return el;}
async function load(){
 const version=++loadVersion;
 const {data:{user},error:ae}=await db.auth.getUser();
 if(version!==loadVersion)return;
 if(ae||!user){info("Увійдіть до робочого кабінету IRBI.");return;}
 const {data:profile,error:pe}=await db.from("profiles").select("role").eq("id",user.id).maybeSingle();
 if(version!==loadVersion)return;
 if(pe||!["admin","dispatcher"].includes(profile?.role)){info("Доступ лише для координатора й адміністратора.");return;}
 currentUser=user.id;
 $("#content").classList.remove("hide");
 const {data,error}=await db.from("bookings").select("id,status,scheduled_at").order("created_at",{ascending:false}).limit(100);
 if(error){info(error.message);return;}
 if(version!==loadVersion)return;
 orders=data||[];
 $("#booking").replaceChildren(...orders.map(b=>option(b.id,b.id.slice(0,8)+" · "+b.status+" · "+new Date(b.scheduled_at).toLocaleDateString("uk-UA"))));
 $("#replyForm").querySelector("button").disabled=!orders.length;
 info(orders.length?"Оберіть заявку для відповіді.":"Заявок поки немає.");
 $("#reply").value=readMessageDraft(currentUser,$("#booking").value);
 await refresh();
}
async function refresh(){
 const version=++refreshVersion;
 const id=$("#booking").value;
 $("#messages").textContent=id?"Завантажуємо листування…":"";
 if(!id){$("#orderDetails").textContent="";return true;}
 const b=orders.find(o=>o.id===id);
 $("#orderDetails").textContent="Заявка "+id.slice(0,8)+" · "+(b?.status||"");
 let response;
 try{response=await db.from("irbi_booking_messages").select("sender_id,audience,body,created_at").eq("booking_id",id).order("created_at",{ascending:false}).limit(100);}
 catch{if(version!==refreshVersion)return false;$("#messages").textContent="Не вдалося завантажити листування. Натисніть «Оновити повідомлення».";return false;}
 if(version!==refreshVersion)return false;
 const {data,error}=response;
 if(error){$("#messages").textContent="Не вдалося завантажити листування. Натисніть «Оновити повідомлення».";return false;}
 $("#messages").replaceChildren();
 if(!data?.length){$("#messages").textContent="Повідомлень за цією заявкою немає.";return true;}
 for(const m of data.reverse()){const p=document.createElement("div");p.className="chat";p.textContent=(m.audience==="staff"?"Клієнт":"IRBI")+" · "+new Date(m.created_at).toLocaleString("uk-UA")+"\n"+m.body;$("#messages").append(p);}
 return true;
}
$("#reply").addEventListener("input",()=>{drafts.set($("#booking").value,$("#reply").value);if(currentUser)saveMessageDraft(currentUser,$("#booking").value,$("#reply").value);});
$("#booking").addEventListener("change",()=>{
 $("#reply").value=drafts.get($("#booking").value)||readMessageDraft(currentUser,$("#booking").value);
 $("#messages").textContent="Завантажуємо листування…";
 info("");
 refresh().catch(e=>info(e.message));
});
$("#reload").addEventListener("click",()=>refresh().catch(e=>info(e.message)));
$("#replyForm").addEventListener("submit",async e=>{
 e.preventDefault();
 if(sending)return;
 const id=$("#booking").value,body=$("#reply").value.trim();if(!id||!body)return;
 const sendVersion=loadVersion;
 sending=true;
 const button=e.currentTarget.querySelector("button");
 const booking=$("#booking"),reply=$("#reply");
 button.disabled=booking.disabled=reply.disabled=true;
 try{
  await sendMessageOnce(db,id,body);
  if(sendVersion!==loadVersion)return;
  drafts.delete(id);
  reply.value="";
  info("Відповідь збережено, клієнту створено сповіщення.");
  const loaded=await refresh();
  if(!loaded)info("Відповідь збережено. Листування не оновлено — натисніть «Оновити повідомлення». Повторно надсилати відповідь не потрібно.");
 }catch(error){
  if(sendVersion!==loadVersion)return;
  info("Не вдалося підтвердити відправлення. Повторіть з тим самим текстом — система перевірить попередню спробу. Для відновлення попереднього тексту перезавантажте сторінку.");
 }finally{
  sending=false;
  button.disabled=booking.disabled=reply.disabled=false;
 }
});
db.auth.onAuthStateChange(event=>{
 if(event==='SIGNED_OUT'){++loadVersion;++refreshVersion;currentUser=null;orders=[];drafts.clear();$("#content").classList.add("hide");$("#messages").replaceChildren();$("#reply").value="";$("#orderDetails").textContent="";info("Сесію завершено. Увійдіть повторно.");}
});
load().catch(e=>info(e.message));
