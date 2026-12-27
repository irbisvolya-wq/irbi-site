import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.95.0';
import {loadIntegrationStatus,describeCrm,describeTelegram} from '/integration-data.js?v=20261227-4';
import {withTimeout} from '/reliable-network.js?v=20261219-2';
const db=createClient('https://xcfbzlyososeetbnrvhf.supabase.co','sb_publishable_FeIEDPRGGRrp42q6mT3ACA_JvHSrhS1');
const $=s=>document.querySelector(s);
let version=0;
const date=value=>value?new Date(value).toLocaleString('uk-UA'):'Не зафіксовано';
function node(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
function clear(){
 $('#content').classList.add('hidden');
 for(const id of ['crmRows','jobs','deliveryRows'])$('#'+id).replaceChildren();
 for(const id of ['crmSummary','telegramSummary','lastSuccess','lastRun','updated'])$('#'+id).textContent='';
}
async function refresh(){
 const request=++version;clear();$('#refresh').disabled=true;$('#status').textContent='Оновлюємо стан інтеграцій…';
 try{
  const snapshot=await withTimeout(loadIntegrationStatus(db));if(request!==version)return;
  const status=describeCrm(snapshot);$('#crmSummary').textContent=status.text;$('#crmSummary').dataset.state=status.state;
  const telegram=describeTelegram(snapshot);$('#telegramSummary').textContent=telegram.text;$('#telegramSummary').dataset.state=telegram.state;
  $('#lastSuccess').textContent='Останній успішний запуск: '+date(snapshot.crm?.last_success_at);
  $('#lastRun').textContent='Завершення останньої спроби: '+date(snapshot.crm?.last_finished_at);
  const kinds={customer:'Клієнти',booking:'Замовлення'},phases={synced:'Синхронізовано',pending:'Очікує',failed:'Помилка',review:'Потрібна ручна перевірка',creating:'Результат створення потребує звірки',linked:'Зв’язано, оновлення ще не завершено'};
  const rows=[...snapshot.entities.map(x=>[kinds[x.source_kind]||'Інший тип',phases[x.phase]||'Інший стан',x.count]),...snapshot.leads.map(x=>['Попередні контакти',phases[x.sync_status]||'Інший стан',x.count])];
  if(!rows.length)rows.push(['Записи','Ще немає',0]);
  for(const values of rows){const tr=document.createElement('tr');for(const value of values)tr.append(node('td',String(value)));$('#crmRows').append(tr);}
  const schedules={'* * * * *':'Щохвилини','*/5 * * * *':'Кожні 5 хвилин','*/10 * * * *':'Кожні 10 хвилин'};
  const jobs={'irbi-hubspot-prelaunch-sync':'Синхронізація HubSpot','irbi-crm-sync-monitor':'Контроль CRM','irbi-telegram-coordinator-send':'Повідомлення Telegram'};
  for(const job of snapshot.jobs)$('#jobs').append(node('p',(jobs[job.jobname]||'Інший процес')+' · '+(job.active?'Увімкнено':'Вимкнено')+' · '+(schedules[job.schedule]||'Інший розклад')));
  if(!snapshot.jobs.length)$('#jobs').append(node('p','Розклад не знайдено.'));
  const channels={telegram:'Telegram',email:'Email',push:'Push'},deliveryStates={pending:'Очікує надсилання',sent:'Сервіс прийняв повідомлення',failed:'Помилка',processing:'Обробляється',uncertain:'Результат невизначений — потрібна звірка',cancelled:'Скасовано'};
  for(const row of snapshot.deliveries)$('#deliveryRows').append(node('p',(channels[row.channel]||'Інший канал')+' · '+(deliveryStates[row.status]||'Інший стан')+' · '+row.count));
  if(!snapshot.deliveries.length)$('#deliveryRows').append(node('p','У черзі немає записів. Доставку цим не перевірено.'));
  $('#updated').textContent='Дані сервера: '+date(snapshot.checked_at);$('#content').classList.remove('hidden');$('#status').textContent='Стан завантажено.';
 }catch(error){if(request!==version)return;clear();$('#status').textContent=error.message==='admin_required'?'Доступ лише адміністратору.':error.message==='sign_in_required'?'Увійдіть через кабінет IRBI.':'Стан не вдалося перевірити. Дані невідомі. Повторіть спробу.';}
 finally{if(request===version)$('#refresh').disabled=false;}
}
$('#refresh').addEventListener('click',()=>void refresh());
db.auth.onAuthStateChange(()=>{++version;clear();$('#refresh').disabled=false;setTimeout(()=>void refresh(),0);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
void refresh();

