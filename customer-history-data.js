const states=new Set(['all','pending','active','completed','cancelled']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const columns='id,service_type,status,scheduled_at,rooms,bathrooms,area_m2,property_type,address,apartment,entrance,floor,access_notes,contact_phone,total,frequency,cleaning_features,created_at,cancellation_reason,duration_minutes,scheduled_end_at';
export async function loadCustomerHistoryPage(db,userId,{status='all',search='',cursor=null,limit=25}={}){
 if(!userId||!states.has(status)||typeof search!=='string'||search.length>120||!Number.isInteger(limit)||limit<1||limit>100)throw Error('invalid_history_filter');
 if(cursor&&(!uuid.test(cursor.id)||!timestamp.test(cursor.createdAt)||!Number.isFinite(new Date(cursor.createdAt).getTime())))throw Error('invalid_history_cursor');
 let query=db.from('bookings').select(columns)
  .eq('customer_id',userId).order('created_at',{ascending:false}).order('id',{ascending:false});
 if(status==='active')query=query.in('status',['confirmed','assigned','accepted','en_route','arrived','in_progress']);
 else if(status!=='all')query=query.eq('status',status);
 const term=search.trim();
 if(uuid.test(term))query=query.eq('id',term);
 else if(term)query=query.ilike('address','%'+term.replace(/[\\%_]/g,'\\$&')+'%');
 if(cursor)query=query.or('created_at.lt.'+cursor.createdAt+',and(created_at.eq.'+cursor.createdAt+',id.lt.'+cursor.id+')');
 const {data,error}=await query.limit(limit+1);
 if(error)throw error;
 if(!Array.isArray(data))throw Error('invalid_history_snapshot');
 const page=data.slice(0,limit),last=page.at(-1);
 if(data.length>limit&&(!last||!uuid.test(last.id)||!timestamp.test(last.created_at)))throw Error('invalid_history_snapshot');
 return {data:page,hasMore:data.length>limit,cursor:last?{id:last.id,createdAt:last.created_at}:null};
}

export async function loadCustomerOrder(db,userId,orderId){
 if(!userId||typeof orderId!=='string'||!uuid.test(orderId))throw Error('invalid_order_link');
 const id=orderId.toLowerCase();
 const {data,error}=await db.from('bookings').select(columns).eq('customer_id',userId).eq('id',id).limit(1);
 if(error)throw error;
 if(!Array.isArray(data)||data.length>1||data.some(row=>row.id!==id))throw Error('invalid_order_snapshot');
 return {data,hasMore:false,cursor:null};
}

