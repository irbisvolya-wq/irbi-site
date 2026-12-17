export function nextStep(role,status){
 const customer={pending:"Що далі: команда IRBI погодить із вами час і остаточну вартість. Для уточнень скористайтеся перепискою нижче.",confirmed:"Що далі: IRBI призначить виконавця. Погоджені параметри наведено в деталях заявки.",assigned:"Що далі: виконавець має прийняти замовлення.",accepted:"Що далі: очікуйте повідомлення про виїзд виконавця.",en_route:"Виконавець у дорозі. Переконайтеся, що контактний телефон доступний.",arrived:"Виконавець на місці. За потреби уточніть доступ до приміщення в переписці.",in_progress:"Прибирання триває. Про завершення повідомимо в кабінеті.",completed:"Прибирання завершено. Якщо є питання до результату, напишіть команді IRBI. Статус виконання сам по собі не підтверджує оплату.",cancelled:"Заявку скасовано. Щоб обрати іншу дату, натисніть «Повторити заявку»."};
 const work={pending:"Наступний крок: погодьте з клієнтом дату, тривалість і вартість, потім підтвердьте заявку.",confirmed:"Наступний крок: перевірте тривалість і графік, потім призначте виконавця.",assigned:"Наступний крок: призначений виконавець має прийняти замовлення.",accepted:"Наступний крок: зафіксуйте виїзд, коли виконавець вирушить на об’єкт.",en_route:"Наступний крок: зафіксуйте прибуття після фактичного прибуття на об’єкт.",arrived:"Наступний крок: перевірте доступ до об’єкта й натисніть «Почати».",in_progress:"Наступний крок: опрацюйте обов’язкові пункти чек-листа, потім завершіть прибирання.",completed:"Прибирання завершено. Перевірте результат та інциденти. Оплата й нарахування обліковуються окремо.",cancelled:"Замовлення скасовано. Виїзд і виконання не потрібні."};
 return (role==="customer"?customer:work)[status]||"Оновіть замовлення, щоб переглянути актуальний статус.";
}
export function readableError(error,fallback="Не вдалося виконати дію. Оновіть дані та спробуйте ще раз."){
 const message=String(error?.message||"");
 const known={forbidden:"Ця дія недоступна для вашої ролі або поточного замовлення.",not_assigned:"Це замовлення вам не призначено.",booking_not_in_progress:"Змінювати чек-лист можна лише під час виконання прибирання.",reason_required:"Вкажіть причину винятку: щонайменше 3 символи.",file_not_uploaded:"Файл не знайдено у сховищі. Оновіть фото перед повторною спробою.",invalid_photo:"Перевірте файл і тип фото та повторіть спробу.",invalid_issue:"Перевірте категорію й опис проблеми: від 8 до 2000 символів.",resolution_required:"Оберіть рішення та додайте обґрунтування щонайменше з 5 символів.",invalid_transition:"Стан уже змінився або ця дія зараз недоступна. Оновіть замовлення.",booking_changed:"Замовлення вже змінив інший користувач. Оновіть дані перед збереженням.",checklist_not_resolved:"Спочатку опрацюйте всі обов’язкові пункти чек-листа.",required_checklist_incomplete:"Спочатку опрацюйте всі обов’язкові пункти чек-листа."};
 if(known[message])return known[message];
 if(error?.code==="42501")return "Немає дозволу на цю дію. Оновіть кабінет або зверніться до координатора.";
 if(error?.code==="23505")return "Такий запис уже існує. Оновіть дані перед повторною спробою.";
 if(/fetch|network|offline/i.test(message))return "Не вдалося з’єднатися з IRBI. Перевірте інтернет і оновіть дані перед повторною дією.";
 return fallback;
}
export const issueCategories={damage:"Пошкодження майна",access:"Доступ до об’єкта",quality:"Якість",safety:"Безпека",delay:"Затримка",other:"Інше"};
export const issueStatuses={open:"Нове",in_review:"У роботі",resolved:"Рішення зафіксовано",closed:"Закрито"};
export const photoPurposes={before:"До прибирання",after:"Після прибирання",issue:"Проблема",damage:"Пошкодження",other:"Інше"};
export function mountConnectionNotice(){
 if(document.getElementById("connectionNotice"))return;
 const notice=document.createElement("p");notice.id="connectionNotice";notice.className="notice";notice.setAttribute("role","status");notice.setAttribute("aria-live","polite");
 const root=document.querySelector(".portal-wrap");if(!root)return;
 root.prepend(notice);
 const update=()=>{notice.hidden=navigator.onLine;notice.textContent=navigator.onLine?"":"Немає з’єднання з інтернетом. Зміни можуть не зберегтися. Після відновлення зв’язку оновіть дані перед повторною дією.";};
 window.addEventListener("online",update);window.addEventListener("offline",update);update();
}
