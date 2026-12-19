// A timeout never means that a server write did not commit. Reuse its receipt.
export async function withTimeout(operation,milliseconds=20000){
 let timer;
 try{return await Promise.race([operation,new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('request_timeout')),milliseconds);
 })]);}finally{clearTimeout(timer);}
}
