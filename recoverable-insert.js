// Preserve a write receipt before sending it. PostgreSQL's primary key prevents
// duplicates even when the response is lost or two retries reach the server.
const tables=new Set(['inventory_movements','inventory_items','booking_expenses','operating_expenses']);
const keyFor=(table,userId)=>'irbi.pending-insert:'+userId+':'+table;
function canonical(value){
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
}
function read(table,userId,storage){
 if(!tables.has(table)||!userId)throw Error('invalid_write_scope');
 const raw=storage.getItem(keyFor(table,userId));
 if(!raw)return null;
 const pending=JSON.parse(raw);
 if(pending.version!==1||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(pending.id)||!pending.payload||typeof pending.payload!=='object'||Array.isArray(pending.payload)||Object.hasOwn(pending.payload,'id'))throw Error('invalid_pending_write');
 return pending;
}
export function restorePendingInsert(table,userId,storage=sessionStorage){
 try{return read(table,userId,storage)?.payload||null;}
 catch{throw Error('Не вдалося прочитати незавершений запис. Перевірте журнал перед новою дією.');}
}
function matches(row,payload){
 return Object.entries(payload).every(([key,value])=>{
  if(typeof value==='number')return row[key]!==null&&row[key]!==undefined&&Number(row[key])===value;
  return row[key]===value;
 });
}
export async function recoverableInsert(db,table,userId,payload,storage=sessionStorage){
 let pending;
 try{
  pending=read(table,userId,storage);
  if(pending&&canonical(pending.payload)!==canonical(payload))return {error:{message:'Попередній запис ще не звірено. Перезавантажте сторінку, щоб відновити його дані, і повторіть збереження.'}};
  if(!pending){
   pending={version:1,id:crypto.randomUUID(),payload};
   const raw=JSON.stringify(pending);
   storage.setItem(keyFor(table,userId),raw);
   if(storage.getItem(keyFor(table,userId))!==raw)throw Error('receipt_not_persisted');
  }
 }catch{return {error:{message:'Не вдалося зберегти номер спроби в цій вкладці. Дозвольте сховище браузера та повторіть. Дані не надіслано.'}};}
 const clear=()=>{try{storage.removeItem(keyFor(table,userId));}catch{}};
 const lookup=async()=>{
  const result=await db.from(table).select(['id',...Object.keys(payload)].join(',')).eq('id',pending.id).maybeSingle();
  if(result.error)throw result.error;
  if(result.data&&!matches(result.data,payload))throw Error('receipt_mismatch');
  return result.data;
 };
 try{
  if(await lookup()){clear();return {error:null,recovered:true};}
  const {error}=await db.from(table).insert({id:pending.id,...pending.payload});
  if(!error){clear();return {error:null};}
  if(error.code==='23505'){
   if(await lookup()){clear();return {error:null,recovered:true};}
  }else if(/^(22|23|42)/.test(error.code||'')||error.code==='P0001'){
   // A PostgreSQL rejection confirms this transaction did not commit.
   clear();return {error:{message:'Сервер відхилив запис. Перевірте поля та права доступу й повторіть.'}};
  }
  throw error;
 }catch{return {error:{message:'Збереження ще не підтверджено. Дані спроби збережені в цій вкладці. Повторіть з тими самими даними — дублікат не створиться.'}};}
}
