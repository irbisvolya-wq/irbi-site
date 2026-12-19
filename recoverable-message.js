import {withTimeout} from "/reliable-network.js?v=20261219-2";
const messageKey=(user,booking)=>'irbi.message.pending:'+user+':'+booking;
export function readMessageAttempt(user,booking,storage=sessionStorage){
 const raw=storage.getItem(messageKey(user,booking));if(!raw)return null;
 const item=JSON.parse(raw);
 if(typeof item.body!=='string'||!item.body.trim()||item.body.length>2000||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.id))throw Error('invalid_message_receipt');
 return item;
}
export function readMessageDraft(user,booking,storage=sessionStorage){
 try{return readMessageAttempt(user,booking,storage)?.body||storage.getItem(messageKey(user,booking)+':draft')||'';}catch{return '';}
}
export function saveMessageDraft(user,booking,body,storage=sessionStorage){
 try{if(body)storage.setItem(messageKey(user,booking)+':draft',body);else storage.removeItem(messageKey(user,booking)+':draft');}catch{}
}
export async function sendMessageOnce(db,booking,body,storage=sessionStorage){
 const {data:{user},error}=await withTimeout(db.auth.getUser());
 if(error||!user)throw Error('customer_required');
 let item=readMessageAttempt(user.id,booking,storage);
 if(item&&item.body!==body.trim())throw Error('message_pending_changed');
 if(!item){
  if(!body.trim()||body.trim().length>2000)throw Error('invalid_message');
  item={id:crypto.randomUUID(),body:body.trim()};const raw=JSON.stringify(item);
  storage.setItem(messageKey(user.id,booking),raw);
  if(storage.getItem(messageKey(user.id,booking))!==raw)throw Error('message_receipt_not_saved');
 }
 const result=await withTimeout(db.rpc('irbi_send_booking_message_once',{p_request_id:item.id,p_booking:booking,p_body:item.body}));
 if(result.error)throw result.error;
 if(!result.data)throw Error('message_save_unconfirmed');
 try{storage.removeItem(messageKey(user.id,booking));storage.removeItem(messageKey(user.id,booking)+':draft');}catch{}
 return result.data;
}
