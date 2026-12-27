import {loadAttentionQueue} from '/attention-data.js?v=20261227-3';
import {withTimeout} from '/reliable-network.js?v=20261219-2';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.95.0';
const db=createClient('https://xcfbzlyososeetbnrvhf.supabase.co','sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1');
const $=s=>document.querySelector(s);
const kinds={pending:'Нова заявка',unassigned:'Без клінера',overdue:'Потрібно уточнити час',issues:'Інцидент',change_reports:'Запит на зміну',amendments:'Погодження змін'};
let version=0,tasks=[];
const pendingReviews=new Set();
function clear(){
 tasks=[];$('#tasks').replaceChildren();$('#content').classList.add('hidden');$('#updated').textContent='';
 for(const k of Object.keys(kinds))$('#'+k+'Count').textContent='—';
}
function element(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
function draw(){
 const root=$('#tasks');root.replaceChildren();
 const selected=tasks.filter(t=>$('#filter').value==='all'||t.kind===$('#filter').value);
 if(!selected.length){const p=element('p',tasks.length?'У цій категорії завдань немає.':'Завдань у цій черзі немає.');p.className='empty';root.append(p);return;}
 for(const task of selected){
  const article=document.createElement('article');article.className='task'+(task.priority===0?' urgent':task.priority===1?' attention':'');
  article.append(element('h2',kinds[task.kind]+' · '+task.title));
  article.append(element('p','Замовлення '+task.bookingId.slice(0,8)));
  article.append(element('p',task.reason));
  if(task.detail)article.append(element('p',task.detail));
  const isAmendment=['change_reports','amendments'].includes(task.kind);
  article.append(element('p',(task.kind==='issues'||isAmendment?'Дата звернення: ':'Заплановано: ')+new Date(task.when).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'})+' (час Києва)'));
  if(task.kind==='amendments'){
   article.append(element('p','Запропонована загальна сума: '+new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Number(task.total))+' ₴'));
   if(task.expiresAt)article.append(element('p','Відповісти до: '+new Date(task.expiresAt).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'})+' (час Києва)'));
  }
  const link=element('a',task.kind==='issues'?'Переглянути інциденти':'Відкрити замовлення');link.className='btn btn-primary';
  link.href='/portal.html?'+new URLSearchParams({order:task.bookingId,...(task.kind==='issues'?{view:'issues'}:isAmendment?{view:'amendments'}:{})});article.append(link);
  if(task.kind==='change_reports'){
   article.append(element('p','Позначка «Опрацьовано» прибирає запит із черги й зберігає його в історії. Вона не погоджує нову ціну чи додаткові роботи.'));
   const done=element('button','Запит опрацьовано');done.type='button';done.className='btn btn-secondary';done.disabled=pendingReviews.has(task.itemId);done.onclick=()=>reviewReport(task,done);article.append(done);
  }
  root.append(article);
 }
}
async function refresh(){
 if(pendingReviews.size)return;
 const request=++version;clear();$('#recovery').classList.add('hidden');$('#status').textContent='Оновлюємо робочу чергу…';
 try{
  const {data:{user},error}=await withTimeout(db.auth.getUser());if(request!==version)return;
  if(error||!user){$('#status').textContent='Увійдіть через кабінет IRBI, щоб переглянути чергу.';return;}
  const {data:profile,error:pe}=await withTimeout(db.from('profiles').select('role').eq('id',user.id).maybeSingle());if(request!==version)return;
  if(pe)throw pe;
  if(!['admin','dispatcher'].includes(profile?.role)){$('#status').textContent='Ця черга доступна лише координатору й адміністратору.';return;}
  const snapshot=await loadAttentionQueue(db,profile.role);if(request!==version)return;
  tasks=snapshot.tasks;
  for(const [k,count] of Object.entries(snapshot.counts))$('#'+k+'Count').textContent=count;
  draw();$('#content').classList.remove('hidden');$('#status').textContent='Робочу чергу завантажено.';
  $('#updated').textContent='Оновлено: '+new Date().toLocaleString('uk-UA');
 }catch{
  if(request!==version)return;
  clear();$('#status').textContent='Не вдалося завантажити повну чергу. Кількість завдань невідома. Спробуйте ще раз.';$('#recovery').classList.remove('hidden');
 }
}
async function reviewReport(task,button){
 if(pendingReviews.has(task.itemId))return;
 const request=version;pendingReviews.add(task.itemId);button.disabled=true;$('#actionStatus').textContent='Зберігаємо позначку…';
 try{
  const {data,error}=await withTimeout(db.rpc('irbi_review_booking_report',{p_report:task.itemId}));
  if(request!==version)return;if(error)throw error;
  if(!data||!Number.isFinite(Date.parse(data)))throw Error('unknown_review_result');
  $('#actionStatus').textContent='Запит позначено опрацьованим. Історія збережена; умови замовлення не змінювалися.';
  pendingReviews.delete(task.itemId);await refresh();
 }catch{
  if(request===version)$('#actionStatus').textContent='Результат позначки не підтверджено. Повторіть для цього запиту або оновіть чергу для звірки. Повтор не створює дубля.';
 }finally{pendingReviews.delete(task.itemId);button.disabled=false;}
}
$('#filter').addEventListener('change',draw);
$('#refresh').addEventListener('click',refresh);$('#retry').addEventListener('click',refresh);
db.auth.onAuthStateChange(event=>{if(event==='TOKEN_REFRESHED')return;++version;pendingReviews.clear();clear();$('#actionStatus').textContent='';$('#status').textContent='Перевіряємо доступ…';setTimeout(refresh,0);});
setInterval(()=>{if(!document.hidden)refresh();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
refresh();

