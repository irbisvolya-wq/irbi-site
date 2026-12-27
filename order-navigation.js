const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readOrderTarget({search='',hash=''}={}){
 const params=new URLSearchParams(search),orders=params.getAll('order');
 const value=orders.length?orders[0]:hash.startsWith('#order-')?hash.slice(7):null;
 if(value===null)return {id:null,view:null,invalid:false};
 if(orders.length>1||!uuid.test(value))return {id:null,view:null,invalid:true};
 return {id:value.toLowerCase(),view:['amendments','messages'].includes(params.get('view'))?params.get('view'):null,invalid:false};
}
export function notificationOrderLink(notification){
 if(!uuid.test(notification?.booking_id||''))return null;
 const id=notification.booking_id.toLowerCase();
 const amendment=['booking_amendment','booking_amendment_decision'].includes(notification.event_type);
 const message=['booking_message','message'].includes(notification.event_type);
 const view=amendment?'amendments':message?'messages':null;
 return {href:'/portal.html?'+new URLSearchParams({order:id,...(view?{view}:{})}),label:amendment?'Переглянути зміни замовлення':message?'Відкрити переписку':'Відкрити замовлення'};
}
