export function quoteOfferState(quote,now=Date.now()){
 const o=quote?.quote_offer;
 if(!o)return 'none';
 if(!['offered','superseded','accepted'].includes(o.state)||!Number.isFinite(Number(o.amount))||Number(o.amount)<1||!Number.isInteger(o.duration_minutes)||o.duration_minutes<30||typeof o.scope!=='string'||!o.scope.trim()||!Number.isFinite(Date.parse(o.scheduled_at))||!Number.isFinite(Date.parse(o.expires_at)))return 'unavailable';
 if(o.state==='accepted')return o.booking_id?'accepted':'unavailable';
 if(o.state==='superseded')return 'superseded';
 if(quote.processing_status!=='in_progress')return 'closed';
 return Date.parse(o.expires_at)<=now||Date.parse(o.scheduled_at)<=now+12*3600000?'expired':'offered';
}
export function quoteOfferFields(offer){
 return [['Запропонована ціна',new Intl.NumberFormat('uk-UA',{maximumFractionDigits:2}).format(Number(offer.amount))+' ₴'],
 ['Початок',new Date(offer.scheduled_at).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'})+' (час Києва)'],
 ['Тривалість',offer.duration_minutes+' хв'],['Узгоджений склад робіт',offer.scope],
 ['Підтвердити до',new Date(offer.expires_at).toLocaleString('uk-UA',{timeZone:'Europe/Kyiv'})+' (час Києва)']];
}
export const quoteAgreementErrors={
 staff_required:'Потрібен доступ координатора або адміністратора.',customer_required:'Увійдіть у клієнтський кабінет.',
 invalid_quote_offer:'Перевірте суму, час, тривалість і склад робіт. Початок — більш ніж за 12 годин і до 90 днів наперед.',
 quote_attempt_changed:'Попередня спроба містить інші дані. Оновіть список для звірки.',lead_changed:'Звернення змінилося. Оновіть список і перевірте актуальні умови.',
 take_first:'Спочатку візьміть звернення в роботу.',lead_owned:'Звернення обробляє інший координатор.',quote_already_accepted:'Клієнт уже підтвердив пропозицію. Перейдіть до замовлення.',
 quote_not_found:'Пропозиція недоступна для цього облікового запису.',quote_superseded:'Координатор змінив умови. Оновіть список і перегляньте нову пропозицію.',
 quote_closed:'Звернення закрито. Зверніться до координатора.',quote_expired:'Строк пропозиції минув. Потрібно погодити новий час із координатором.'
};
// Date/time inputs always mean Kyiv, irrespective of the coordinator's device zone.
export function kyivQuoteTime(day,time){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d{2}:\d{2}$/.test(time))throw Error('invalid_time');
 const format=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const matches=[];
 for(const offset of ['+02:00','+03:00']){
  const d=new Date(day+'T'+time+':00'+offset);if(!Number.isFinite(d.getTime()))continue;
  const parts=Object.fromEntries(format.formatToParts(d).map(p=>[p.type,p.value]));
  if(parts.year+'-'+parts.month+'-'+parts.day===day&&parts.hour+':'+parts.minute===time)matches.push(d.toISOString());
 }
 if(matches.length!==1)throw Error('invalid_or_ambiguous_time');
 return matches[0];
}
