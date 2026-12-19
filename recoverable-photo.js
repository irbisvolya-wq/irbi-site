import {withTimeout} from "/reliable-network.js?v=20261219-2";
const photoKey=(user,booking)=>'irbi.photo.pending:'+user+':'+booking;
export function readPhotoAttempt(user,booking,storage=sessionStorage){
 const raw=storage.getItem(photoKey(user,booking));
 if(!raw)return null;
 const item=JSON.parse(raw);
 if(item.booking!==booking||typeof item.path!=='string'||!item.path.startsWith(booking+'/')
 ||!['before','after','issue','other'].includes(item.purpose)||typeof item.caption!=='string'
 ||typeof item.name!=='string'||!Number.isFinite(item.size))throw Error('invalid_photo_receipt');
 return item;
}
export async function savePhotoOnce(db,user,booking,image,purpose,caption,storage=sessionStorage){
 let item=readPhotoAttempt(user,booking,storage);
 if(!item){
  if(!image||image.size<=0||image.size>10*1024*1024||!['image/jpeg','image/png','image/webp'].includes(image.type))throw Error('invalid_photo');
  if(!['before','after','issue','other'].includes(purpose)||caption.length>500)throw Error('invalid_photo');
  const ext=image.type==='image/jpeg'?'jpg':image.type==='image/png'?'png':'webp';
  item={booking,path:booking+'/'+crypto.randomUUID()+'.'+ext,purpose,caption,name:image.name,size:image.size,type:image.type,lastModified:image.lastModified};
  const raw=JSON.stringify(item);storage.setItem(photoKey(user,booking),raw);
  if(storage.getItem(photoKey(user,booking))!==raw)throw Error('photo_receipt_not_saved');
 }
 const register=()=>withTimeout(db.rpc('irbi_register_photo_once',{p_booking:booking,p_path:item.path,p_purpose:item.purpose,p_caption:item.caption,p_issue:null}));
 // Reconcile before upload: registration may already have succeeded.
 let result=await register();
 if(result.error?.message==='file_not_uploaded'){
  if(!image)throw Error('photo_reselect_required');
  if(image.name!==item.name||image.size!==item.size||image.type!==item.type||image.lastModified!==item.lastModified)throw Error('photo_reselect_required');
  const uploaded=await withTimeout(db.storage.from('irbi-job-photos').upload(item.path,image,{contentType:item.type,upsert:false}),60000);
  if(uploaded.error&&!['409','Duplicate'].includes(String(uploaded.error.statusCode))&&!/already exists|duplicate/i.test(uploaded.error.message||''))throw uploaded.error;
  result=await register();
 }
 if(result.error)throw result.error;
 if(!result.data)throw Error('photo_save_unconfirmed');
 try{storage.removeItem(photoKey(user,booking));}catch{}
 return result.data;
}
