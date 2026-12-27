const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const titles={booking_received:'Нова заявка на прибирання',change_report:'Запит на зміну замовлення',amendment_accepted:'Клієнт підтвердив зміни',amendment_declined:'Клієнт відхилив зміни',lead_received:'Нове попереднє звернення'};
export function coordinatorText(payload){
 if(!payload||!Object.hasOwn(titles,payload.event))throw Error('invalid_delivery_payload');
 const booking=payload.event==='lead_received'?null:payload.booking_id;
 if(payload.event!=='lead_received'&&!uuid.test(booking||''))throw Error('invalid_delivery_payload');
 return 'IRBI · '+titles[payload.event]+(booking?'\nЗамовлення '+booking.slice(0,8):'')+'\n'+(booking?'https://irbicleaning.com/portal.html?order='+booking+'&view=amendments':'https://irbicleaning.com/leads.html');
}
export function classifyTelegram(status,body){
 if(status===200&&body?.ok===true&&Number.isSafeInteger(body.result?.message_id))return {state:'sent',messageId:String(body.result.message_id)};
 if(status===429&&body?.ok===false&&Number.isInteger(body.parameters?.retry_after)&&body.parameters.retry_after>0)return {state:'pending',retryAfter:Math.min(body.parameters.retry_after,86400),error:'telegram_rate_limited'};
 if([400,401,403,404].includes(status)&&body?.ok===false)return {state:'failed',error:'telegram_rejected_'+status};
 return {state:'uncertain',error:'telegram_response_unknown'};
}
export async function deliverTelegram({token,chatId,payload,fetcher=fetch}){
 if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token||'')||!/^-[1-9]\d*$|^[1-9]\d*$/.test(chatId||''))return {state:'failed',error:'telegram_configuration_invalid'};
 let text;try{text=coordinatorText(payload);}catch{return {state:'failed',error:'invalid_delivery_payload'};}
 try{
  const response=await fetcher('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:chatId,text,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(12000)});
  const body=await response.json();return classifyTelegram(response.status,body);
 }catch{return {state:'uncertain',error:'telegram_network_unknown'};}
}
