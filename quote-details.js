export function quoteDetailFields(details){
 if(!details||typeof details!=='object')return [];
 const services={regular:'Підтримувальне',general:'Генеральне',move:'Заселення / виселення',repair:'Після ремонту'};
 const types={apartment:'Квартира',house:'Будинок',office:'Офіс',other:'Інше'};
 const frequency={once:'Один раз',weekly:'Щотижня',biweekly:'Раз на 2 тижні',monthly:'Щомісяця'};
 const addons={balcony:'Балкон / лоджія',fridge:'Холодильник усередині',oven:'Духовка усередині',cabinets:'Шафи усередині'};
 const wanted=Object.keys(addons).filter(key=>details.p_addons?.[key]===true).map(key=>addons[key]);
 const date=new Date(details.p_scheduled_at);
 return [
  ['Послуга',services[details.p_service]||'Не вказано'],['Тип приміщення',types[details.p_property_type]||'Не вказано'],
  ['Кімнати / санвузли',String(details.p_rooms??'—')+' / '+String(details.p_bathrooms??'—')],['Площа',String(details.p_area_m2??'—')+' м²'],
  ['Бажаний час',Number.isFinite(date.getTime())?date.toLocaleString('uk-UA'):'Не вказано'],['Адреса',details.p_address||'Не вказано'],
  ['Квартира / офіс',details.p_apartment||'—'],['Під’їзд',details.p_entrance||'—'],['Поверх',details.p_floor||'—'],
  ['Телефон',details.p_phone||'Не вказано'],['Доступ і побажання',details.p_access_notes||'—'],
  ['Періодичність',frequency[details.p_frequency]||'Не вказано'],['Додаткові роботи',wanted.join(', ')||'Не замовлено']
 ];
}
