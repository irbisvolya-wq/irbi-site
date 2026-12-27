import {withTimeout} from '/reliable-network.js?v=20261219-2';
const staffRoles=new Set(['admin','dispatcher']);
export const attentionKinds=['pending','unassigned','overdue','issues','change_reports','amendments'];
const activeStatuses=['assigned','accepted','en_route','arrived','in_progress'];
const services={regular:'Підтримувальне',general:'Генеральне',move:'Заселення / виселення',repair:'Після ремонту'};
const categories={damage:'Пошкодження',access:'Проблема доступу',quality:'Якість',safety:'Безпека',delay:'Затримка',other:'Інше'};
async function allPages(query){
 const rows=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await withTimeout(query().range(offset,offset+499));
  if(error)throw error;
  if(!Array.isArray(data))throw new Error('attention_unavailable');
  rows.push(...data);
  if(data.length<500)return rows;
 }
}
export function buildAttentionTasks(bookings,issues,now=new Date()){
 const stamp=new Date(now).getTime();
 if(!Number.isFinite(stamp))throw new Error('invalid_time');
 const tasks=[];
 for(const b of bookings){
  const start=new Date(b.scheduled_at).getTime();
  const end=b.scheduled_end_at?new Date(b.scheduled_end_at).getTime():NaN;
  let kind,reason,priority;
  if(b.status==='pending'){
   kind='pending';priority=start<stamp?1:3;
   reason=start<stamp?'Бажаний час уже минув. Погодьте нову дату з клієнтом.':'Погодьте з клієнтом час, тривалість і вартість.';
  }else if(b.status==='confirmed'&&!b.assigned_cleaner_id){
   kind='unassigned';priority=start<stamp?1:2;
   reason=start<stamp?'Погоджений час уже минув, клінера не призначено. Зв’яжіться з клієнтом.':'Погоджено з клієнтом. Потрібно призначити клінера.';
  }else if(activeStatuses.includes(b.status)&&((b.status!=='in_progress'&&start<stamp)||(b.status==='in_progress'&&end<stamp))){
   kind='overdue';priority=1;
   reason=b.status==='in_progress'?'Плановий час завершення минув. Уточніть перебіг роботи.':'Плановий час початку минув, роботу ще не розпочато. Уточніть статус.';
  }else continue;
  tasks.push({id:'booking:'+b.id,bookingId:b.id,kind,priority,title:services[b.service_type]||'Прибирання',reason,when:b.scheduled_at,status:b.status});
 }
 for(const issue of issues){
  if(!['open','in_review','resolved'].includes(issue.status))continue;
  tasks.push({id:'issue:'+issue.id,bookingId:issue.booking_id,kind:'issues',priority:issue.status==='resolved'?4:issue.category==='safety'?0:1,
   title:categories[issue.category]||'Проблема за замовленням',reason:issue.status==='open'?'Нове звернення. Перегляньте й візьміть у роботу.':issue.status==='in_review'?'Звернення у роботі. Перевірте, чи потрібне рішення.':'Рішення зафіксовано. Перевірте виконання перед закриттям.',when:issue.created_at,status:issue.status});
 }
 tasks.sort((a,b)=>a.priority-b.priority||(new Date(a.when)-new Date(b.when))||a.id.localeCompare(b.id));
 return tasks;
}
export async function loadAttentionQueue(db,role,now=new Date()){
 if(!staffRoles.has(role))throw new Error('staff_required');
 const [bookings,issues,amendments]=await Promise.all([
  allPages(()=>db.from('bookings').select('id,service_type,status,scheduled_at,scheduled_end_at,assigned_cleaner_id').in('status',['pending','confirmed',...activeStatuses]).order('scheduled_at',{ascending:true}).order('id',{ascending:true})),
  allPages(()=>db.from('booking_issues').select('id,booking_id,category,status,created_at').in('status',['open','in_review','resolved']).order('created_at',{ascending:true}).order('id',{ascending:true})),
  loadAmendmentAttention(db)
 ]);
 const tasks=[...buildAttentionTasks(bookings,issues,now),...buildAmendmentTasks(amendments)];
 tasks.sort((a,b)=>a.priority-b.priority||(new Date(a.when)-new Date(b.when))||a.id.localeCompare(b.id));
 const counts=Object.fromEntries(attentionKinds.map(k=>[k,tasks.filter(t=>t.kind===k).length]));
 return {tasks,counts};
}

export function buildAmendmentTasks(rows){
 const reasons={waiting:'Клієнт ще не відповів. До його згоди діють попередні умови; додаткові роботи не погоджені.',expired:'Строк пропозиції минув. Зв’яжіться з клієнтом, відкличте або підготуйте нові умови.',stale:'Замовлення змінилося. Перевірте поточні умови й підготуйте нову пропозицію.',closed:'Замовлення вже закрите. Перевірте та відкличте непогоджену пропозицію.'};
 return rows.map(row=>{
  if(!['change_reports','amendments'].includes(row.kind)||!(row.kind==='change_reports'?row.state==='open':Object.hasOwn(reasons,row.state))||typeof row.item_id!=='string'||typeof row.booking_id!=='string'||!Number.isFinite(Date.parse(row.created_at)))throw Error('invalid_amendment_queue');
  return {id:row.id,itemId:row.item_id,bookingId:row.booking_id,kind:row.kind,priority:row.state==='waiting'?2:1,title:services[row.service_type]||'Прибирання',reason:row.kind==='change_reports'?'Новий запит. Перегляньте його та погодьте необхідні зміни з клієнтом.':reasons[row.state],detail:row.detail,when:row.created_at,expiresAt:row.expires_at,total:row.total,status:row.state};
 });
}
export async function loadAmendmentAttention(db){
 const rows=[],seen=new Set(),cursors=new Set();let cursor=null;
 do{
  const {data,error}=await withTimeout(db.rpc('irbi_amendment_attention',{p_cursor:cursor,p_limit:500}));
  if(error)throw error;
  if(!data||!Array.isArray(data.items)||data.items.length>500||!(data.next_cursor===null||typeof data.next_cursor==='object'&&data.next_cursor))throw Error('invalid_amendment_queue');
  for(const row of data.items){if(typeof row.id!=='string'||seen.has(row.id))throw Error('amendment_queue_changed');seen.add(row.id);rows.push(row);}
  cursor=data.next_cursor;
  if(cursor){
   const last=data.items.at(-1),signature=JSON.stringify(cursor);
   if(!last||cursor.id!==last.id||cursor.created_at!==last.created_at||cursors.has(signature))throw Error('invalid_amendment_cursor');
   cursors.add(signature);
  }
 }while(cursor);
 return rows;
}

