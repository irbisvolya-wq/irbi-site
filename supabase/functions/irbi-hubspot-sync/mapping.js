export function normalizePhone(value){
 const phone=String(value??'').replace(/[^0-9+]/g,'');
 if(!/^\+?[0-9]{9,15}$/.test(phone))return null;
 return phone.startsWith('0')&&phone.length===10?'+38'+phone:phone;
}
export function customerCreateProperties(customer){
 const properties={external_customer_id:customer.id};
 const name=String(customer.full_name??'').trim();
 if(name)properties.firstname=name;
 if(customer.email)properties.email=customer.email.trim().toLowerCase();
 const phone=normalizePhone(customer.phone);if(phone)properties.phone=phone;
 return properties;
}
export const stageFor=status=>({pending:'appointmentscheduled',confirmed:'contractsent',assigned:'6178861251',accepted:'6178861251',en_route:'6178861251',arrived:'6178861251',in_progress:'6184292542',completed:'closedwon',cancelled:'closedlost'}[status]);
