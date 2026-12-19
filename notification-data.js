import {withTimeout} from '/reliable-network.js?v=20261219-2';
export async function loadNotificationSnapshot(db,userId,limit=100){
 if(!userId||!Number.isInteger(limit)||limit<1||limit>10000)throw Error('invalid_notification_scope');
 const countPromise=withTimeout(db.from('irbi_notifications').select('id',{count:'exact',head:true}).eq('user_id',userId).is('read_at',null));
 const listPromise=(async()=>{
  const all=[],seen=new Set();
  while(all.length<limit+1){
   const start=all.length,end=Math.min(start+99,limit);
   const result=await withTimeout(db.from('irbi_notifications').select('id,booking_id,title,body,event_type,read_at,created_at').eq('user_id',userId).order('created_at',{ascending:false}).order('id',{ascending:false}).range(start,end));
   if(result.error)throw result.error;
   if(!Array.isArray(result.data))throw Error('invalid_notification_snapshot');
   for(const row of result.data){if(typeof row.id!=="string"||seen.has(row.id))throw Error("notification_snapshot_changed");seen.add(row.id);}
   all.push(...result.data);
   if(result.data.length<end-start+1)break;
  }
  return all;
 })();
 const [countResult,rows]=await Promise.all([countPromise,listPromise]);
 if(countResult.error)throw countResult.error;
 if(!Number.isInteger(countResult.count)||countResult.count<0)throw Error('notification_count_unknown');
 return {data:rows.slice(0,limit),unreadCount:countResult.count,hasMore:rows.length>limit};
}
