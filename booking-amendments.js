import {withTimeout} from '/reliable-network.js?v=20261219-2';

const active=new Set(['confirmed','assigned','accepted','en_route','arrived','in_progress']);
const states={offered:'Очікує рішення клієнта',accepted:'Підтверджено клієнтом',declined:'Відхилено клієнтом',withdrawn:'Відкликано координатором',superseded:'Замінено новою пропозицією'};
const methods={report:'irbi_report_booking_change',proposal:'irbi_propose_booking_amendment',decision:'irbi_decide_booking_amendment'};
const errors={
 staff_required:'Потрібен доступ координатора або адміністратора.',booking_forbidden:'Замовлення недоступне для цього облікового запису.',
 invalid_change_report:'Опишіть зміну: від 5 до 2000 символів.',invalid_amendment:'Перевірте суму, тривалість, склад робіт і причину.',
 booking_changed:'Замовлення змінилося. Оновіть умови перед новою пропозицією.',amendment_locked:'Замовлення ще не погоджене або вже закрите.',
 amendment_not_needed:'Умови не змінилися.',amendment_attempt_changed:'Спроба вже містить інші дані. Спочатку повторіть незавершену дію.',
 amendment_already_decided:'Пропозиція вже закрита або замінена. Оновіть умови.',amendment_expired:'Строк пропозиції минув. Потрібна нова пропозиція координатора.',
 amendment_stale:'Умови замовлення змінилися. Потрібна нова пропозиція координатора.',invalid_amendment_decision:'Оберіть доступне рішення.',
 payment_reconciliation_required:'Є оплати або повернення, які потребують звірки адміністратором.',payroll_reconciliation_required:'Є нарахування клінеру. Спочатку потрібна звірка адміністратором.',
 change_report_rate_limited:'Ліміт запитів на зміну вичерпано. Зв’яжіться з координатором.',cleaner_unavailable:'Нова тривалість припадає на недоступний час клінера.',
 storage_unavailable:'Не вдалося зберегти спробу на цьому пристрої. Дозвольте збереження даних сайту та повторіть.',
 attempt_pending:'Є незавершена спроба з іншими даними. Натисніть «Повторити незавершену дію».',session_changed:'Сесія змінилася. Відкрийте замовлення після входу.'
};
const busy=new Set();
const money=value=>new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Number(value))+' ₴';
const date=value=>new Date(value).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'})+' (час Києва)';
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function amendmentState(offer,status,now=Date.now()){
 if(!offer||!states[offer.state])return 'unavailable';
 if(offer.state!=='offered')return offer.state;
 if(typeof offer.id!=='string'||!Number.isFinite(Number(offer.new_total))||Number(offer.new_total)<1||!Number.isInteger(offer.new_duration)||offer.new_duration<15||typeof offer.new_scope!=='string'||offer.new_scope.trim().length<10)return 'unavailable';
 if(!active.has(status))return 'closed';
 if(!Number.isFinite(Date.parse(offer.expires_at)))return 'unavailable';
 if(Date.parse(offer.expires_at)<=now)return 'expired';
 return offer.stale?'stale':'offered';
}
// Persist the exact RPC arguments before a write. A lost response or reload must
// retry the same request; accepting one offer can never accept its replacement.
export function createAmendmentWriter({db,userId,bookingId,storage=globalThis.localStorage,isCurrent=()=>true}){
 const key=kind=>'irbi:amendment:'+userId+':'+bookingId+':'+kind;
 function pending(kind){
  if(!methods[kind])throw Error('invalid_amendment');
  try{
   const raw=storage.getItem(key(kind));if(!raw)return null;
   const saved=JSON.parse(raw);
   if(saved.user!==userId||saved.booking!==bookingId||saved.kind!==kind||!saved.args||typeof saved.args!=='object')throw Error();
   if(kind==='decision'?!['accepted','declined','withdrawn'].includes(saved.args.p_decision)||typeof saved.args.p_amendment!=='string':saved.args.p_booking!==bookingId||typeof saved.args.p_request!=='string')throw Error();
   return saved;
  }catch{throw Error('storage_unavailable');}
 }
 async function write(kind,payload){
  if(!isCurrent())throw Error('session_changed');
  if(busy.has(key(kind)))throw Error('attempt_pending');
  const old=pending(kind),logical=args=>{const {p_request,...rest}=args;return JSON.stringify(rest);};
  if(old&&logical(old.args)!==logical(payload))throw Error('attempt_pending');
  const saved=old||{user:userId,booking:bookingId,kind,args:kind==='decision'?payload:{p_request:crypto.randomUUID(),...payload}};
  try{storage.setItem(key(kind),JSON.stringify(saved));}catch{throw Error('storage_unavailable');}
  busy.add(key(kind));
  try{
   const result=await withTimeout(db.rpc(methods[kind],saved.args));
   if(result.error){
    // Only a confirmed database rejection permits different parameters.
    if(errors[result.error.message]||result.error.code==='23P01')try{storage.removeItem(key(kind));}catch{}
    throw result.error;
   }
   if(!result.data)throw Error('unconfirmed_write');
   try{storage.removeItem(key(kind));}catch{}
   return result.data;
  }finally{busy.delete(key(kind));}
 }
 return {pending,write};
}

export function mountBookingAmendments({db,booking,role,userId,block,refresh,isCurrent=()=>true,storage}){
 if(!['customer','cleaner','admin','dispatcher'].includes(role)||booking.status==='pending')return;
 const staff=['admin','dispatcher'].includes(role);
 const section=node('details');section.className='booking-amendments notice';
 section.append(node('summary','Зміни обсягу та вартості'));block.append(section);
 const content=node('div'),info=node('p');info.setAttribute('role','status');info.setAttribute('aria-live','polite');
 const reload=node('button','Оновити умови');reload.type='button';reload.className='btn btn-secondary';section.append(reload,info,content);
 const writer=createAmendmentWriter({db,userId,bookingId:booking.id,storage,isCurrent});
 let loaded=false,loading=false,saving=false,snapshot;
 const current=()=>isCurrent();
 const message=error=>error.code==='23P01'?'Нова тривалість конфліктує з іншим замовленням клінера. Координатор має змінити умови.':errors[error.message]||'Відповідь не підтверджена. Повторіть незавершену дію або оновіть умови для звірки; не надсилайте інші дані.';
 function button(parent,text,click){const b=node('button',text);b.type='button';b.className='btn btn-secondary';b.onclick=click;parent.append(b);return b;}
 async function save(kind,payload,controls=[]){
  if(saving||!current())return false;saving=true;controls.forEach(n=>n.disabled=true);reload.disabled=true;info.textContent='Зберігаємо…';
  try{
   await writer.write(kind,payload);if(!current())return false;
   info.textContent=kind==='report'?'Запит передано координатору. Умови замовлення не змінені.':kind==='proposal'?'Пропозицію надіслано клієнту. До його підтвердження діють попередні умови.':'Рішення збережено.';
   try{await refresh();}catch{info.textContent+=' Оновіть сторінку для перевірки; повторно надсилати дію не потрібно.';}
   return true;
  }catch(error){if(current())info.textContent=message(error);return false;}
  finally{saving=false;if(current()){reload.disabled=false;controls.forEach(n=>n.disabled=false);}}
 }
 async function load(savedMessage=''){
  if(loading||saving||!current())return;loading=true;reload.disabled=true;content.replaceChildren();info.textContent='Завантажуємо умови…';
  try{
   const {data,error}=await withTimeout(db.rpc('irbi_booking_amendments',{p_booking:booking.id}));
   if(!current())return;if(error)throw error;
   if(!data||!Array.isArray(data.offers)||!Array.isArray(data.reports)||!data.updated_at)throw Error('invalid_snapshot');
   snapshot=data;loaded=true;info.textContent=savedMessage||'До підтвердження клієнтом діють попередні умови. Додаткові роботи за непогодженою пропозицією не виконуйте.';
   content.append(node('p','Поточна погоджена вартість: '+money(data.total)),node('p','Поточна тривалість: '+data.duration_minutes+' хв'));
   if(data.scope)content.append(node('p','Поточний склад робіт: '+data.scope));
   const pendingKinds=[];
   for(const kind of Object.keys(methods)){
    const receipt=writer.pending(kind);if(!receipt)continue;pendingKinds.push(kind);
    const resume=node('section');resume.className='notice';resume.append(node('p','Незавершена дія: '+({report:'запит координатору',proposal:'пропозиція умов',decision:'рішення щодо пропозиції'}[kind])));
    for(const [key,value] of Object.entries(receipt.args))if(['p_body','p_total','p_duration','p_scope','p_reason','p_decision','p_amendment'].includes(key))resume.append(node('p',({p_body:'Запит',p_total:'Сума',p_duration:'Хвилин',p_scope:'Склад робіт',p_reason:'Причина',p_decision:'Рішення',p_amendment:'Пропозиція'}[key])+': '+(states[value]||value)));
    const retry=button(resume,'Повторити незавершену дію',async()=>{
     const {p_request,...payload}=receipt.args;
     if(await save(kind,payload,[retry])){retry.disabled=true;await load(info.textContent);}
    });content.append(resume);
   }
   if(active.has(data.status)){
    if(!pendingKinds.includes('report'))reportForm();
    if(staff&&!pendingKinds.includes('proposal'))proposalForm();
   }
   content.append(node('h4','Пропозиції та рішення (останні 20)'));
   if(!data.offers.length)content.append(node('p','Пропозицій змін ще немає.'));
   for(const offer of data.offers)offerCard(offer,pendingKinds.includes('decision'));
   content.append(node('h4','Запити координатору (останні 20)'));
   for(const report of data.reports)content.append(node('p',report.author+' · '+date(report.created_at)+' — '+report.body+' · '+(report.reviewed_at?'Опрацьовано '+date(report.reviewed_at):'Очікує координатора')));
   if(!data.reports.length)content.append(node('p','Доступних запитів немає.'));
  }catch(error){if(current()){loaded=false;content.replaceChildren();info.textContent=savedMessage?savedMessage+' Не вдалося оновити умови. Повторіть читання кнопкою «Оновити умови».':message(error);}}
  finally{loading=false;if(current())reload.disabled=false;}
 }
 function field(form,title,input){const label=node('label',title);label.append(input);form.append(label);return input;}
 function textarea(form,title,min,max){const input=node('textarea');input.required=true;input.minLength=min;input.maxLength=max;input.rows=3;input.style.cssText='display:block;width:100%;padding:10px';return field(form,title,input);}
 function reportForm(){
  const form=node('form');form.append(node('h4','Запит на зміну координатору'));
  form.append(node('p','Опишіть додаткові роботи або бажані зміни. Запит бачите ви та координатор; він не змінює ціну автоматично.'));
  const body=textarea(form,'Що потрібно змінити',5,2000),send=node('button','Передати координатору');send.type='submit';send.className='btn btn-secondary';form.append(send);content.append(form);
  form.onsubmit=async event=>{event.preventDefault();if(!form.reportValidity())return;const value=body.value.trim();if(value.length<5){info.textContent=errors.invalid_change_report;return;}
   if(await save('report',{p_booking:booking.id,p_body:value},[body,send])){body.value='';send.disabled=true;await load(info.textContent);}
  };
 }
 function proposalForm(){
  const form=node('form');form.append(node('h4','Запропонувати нові умови'));
  form.append(node('p','Вкажіть повну підсумкову суму та повний склад робіт. Нова пропозиція замінить попередню непогоджену. Строк відповіді — 24 години.'));
  const total=node('input');total.type='number';total.min='1';total.max='1000000';total.step='0.01';total.required=true;total.value=String(snapshot.total);field(form,'Нова загальна вартість, ₴',total);
  const duration=node('input');duration.type='number';duration.min='15';duration.max='1440';duration.step='1';duration.required=true;duration.value=String(snapshot.duration_minutes||120);field(form,'Нова загальна тривалість, хв',duration);
  const scope=textarea(form,'Повний погоджуваний склад робіт',10,2000);scope.value=snapshot.scope||'';
  const reason=textarea(form,'Причина зміни (її побачить клієнт)',5,1000);
  const send=node('button','Надіслати клієнту на погодження');send.type='submit';send.className='btn btn-primary';form.append(send);content.append(form);
  form.onsubmit=async event=>{event.preventDefault();if(!form.reportValidity())return;
   const amount=Number(total.value),minutes=Number(duration.value);
   if(!Number.isFinite(amount)||amount<1||amount>1000000||!/^\d+(?:\.\d{1,2})?$/.test(total.value)||!Number.isInteger(minutes)||minutes<15||minutes>1440||scope.value.trim().length<10||reason.value.trim().length<5){info.textContent=errors.invalid_amendment;return;}
   const payload={p_booking:booking.id,p_expected_updated_at:snapshot.updated_at,p_total:amount,p_duration:minutes,p_scope:scope.value.trim(),p_reason:reason.value.trim()};
   if(await save('proposal',payload,[total,duration,scope,reason,send])){send.disabled=true;await load(info.textContent);}
  };
 }
 function offerCard(offer,hasPending){
  const card=node('section');card.className='notice';card.style.overflowWrap='anywhere';const state=amendmentState(offer,snapshot.status);
  const label=states[state]||({expired:'Строк минув',stale:'Потрібне повторне погодження',closed:'Замовлення закрите',unavailable:'Умови недоступні'}[state]);
  card.append(node('h4','Пропозиція №'+offer.revision+' · '+label));
  const table=node('table');table.className='portal-table';const head=node('tr');for(const v of ['Умова','Було','Запропоновано'])head.append(node('th',v));table.append(head);
  for(const row of [['Вартість',money(offer.previous_total),money(offer.new_total)],['Тривалість',offer.previous_duration+' хв',offer.new_duration+' хв'],['Повний склад робіт',offer.previous_scope||'Окремо не зазначено',offer.new_scope]]){const tr=node('tr');for(const v of row)tr.append(node('td',v));table.append(tr);}const tableWrap=node('div');tableWrap.style.overflowX='auto';tableWrap.append(table);card.append(tableWrap);
  card.append(node('p','Причина: '+offer.reason),node('p','Створено: '+date(offer.created_at)),node('p','Відповісти до: '+date(offer.expires_at)));
  if(offer.decided_at)card.append(node('p','Рішення: '+date(offer.decided_at)));
  const controls=[];
  if(role==='customer'&&state==='offered'&&!hasPending){
   const check=node('input');check.type='checkbox';check.style.width='auto';field(card,'Погоджую нову загальну суму, тривалість і повний склад робіт',check);controls.push(check);
   const accept=button(card,'Підтвердити нові умови',async()=>{if(!check.checked||amendmentState(offer,snapshot.status)!=='offered')return;if(await save('decision',{p_amendment:offer.id,p_decision:'accepted'},controls))await load(info.textContent);});
   const decline=button(card,'Відхилити зміни',async()=>{if(await save('decision',{p_amendment:offer.id,p_decision:'declined'},controls))await load(info.textContent);});controls.push(accept,decline);
  }
  if(staff&&offer.state==='offered'&&!hasPending){const withdraw=button(card,'Відкликати пропозицію',async()=>{if(await save('decision',{p_amendment:offer.id,p_decision:'withdrawn'},[withdraw]))await load(info.textContent);});}
  content.append(card);
 }
 reload.onclick=()=>load();
 section.addEventListener('toggle',()=>{if(section.open&&!loaded)void load();});
 return {load,section};
}
