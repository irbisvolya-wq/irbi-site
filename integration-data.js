export function describeCrm(snapshot,now=new Date()){
 if(!snapshot||!Array.isArray(snapshot.jobs)||!Array.isArray(snapshot.entities)||!Array.isArray(snapshot.leads)||!Array.isArray(snapshot.deliveries))throw Error('invalid_snapshot');
 const health=snapshot.crm;
 if(!health)return {state:'unknown',text:'Історії запусків ще немає. Робота синхронізації не підтверджена.'};
 const last=new Date(health.last_success_at).getTime(),stamp=new Date(now).getTime();
 if(!Number.isFinite(stamp))throw Error('invalid_time');
 const review=snapshot.entities.some(x=>['review','failed','creating'].includes(x.phase)&&Number(x.count)>0)
  ||snapshot.leads.some(x=>x.sync_status==='failed'&&Number(x.count)>0);
 if(health.has_error||Number(health.failures)>0||review)return {state:'attention',text:'Є помилки або записи, що потребують перевірки. Успішний попередній запуск не закриває ці випадки.'};
 if(!snapshot.jobs.some(x=>x.jobname==='irbi-hubspot-prelaunch-sync'&&x.active===true))return {state:'attention',text:'Плановий запуск синхронізації вимкнений або не знайдений.'};
 if(!health.last_success_at||!Number.isFinite(last)||last>stamp||stamp-last>15*60000)return {state:'attention',text:'Немає підтвердженого успішного запуску за останні 15 хвилин. Потрібна перевірка.'};
 return {state:'ok',text:'Нещодавній запуск завершився без зафіксованих помилок. Це підтвердження роботи CRM, а не доставки email чи Telegram.'};
}
export async function loadIntegrationStatus(db){
 const {data:{user},error}=await db.auth.getUser();
 if(error||!user)throw Error('sign_in_required');
 const {data:profile,error:roleError}=await db.from('profiles').select('role').eq('id',user.id).maybeSingle();
 if(roleError)throw roleError;
 if(profile?.role!=='admin')throw Error('admin_required');
 const result=await db.rpc('irbi_integration_status');if(result.error)throw result.error;
 describeCrm(result.data);return result.data;
}

export function describeTelegram(snapshot){
 if(typeof snapshot?.telegram?.enabled!=='boolean')return {state:'unknown',text:'Стан підключення Telegram невідомий. Оновіть дані.'};
 if(!snapshot.telegram.enabled)return {state:'disabled',text:'Telegram не підключено. Зовнішні повідомлення не надсилаються.'};
 if(!snapshot.jobs?.some(job=>job.jobname==='irbi-telegram-coordinator-send'&&job.active))return {state:'attention',text:'Канал увімкнений, але планове надсилання вимкнене. Потрібна перевірка.'};
 const deliveries=snapshot.deliveries?.filter(row=>row.channel==='telegram')||[];
 if(deliveries.some(row=>['uncertain','failed'].includes(row.status)&&Number(row.count)>0))return {state:'attention',text:'Є помилки або невизначені результати. Невизначені повідомлення автоматично не повторюються — потрібна звірка.'};
 if(deliveries.some(row=>row.status==='sent'&&Number(row.count)>0))return {state:'ok',text:'Telegram прийняв повідомлення. Фактичне отримання координатором перевіряється окремо.'};
 return {state:'unknown',text:'Канал увімкнений, але успішне надсилання ще не зафіксовано.'};
}

