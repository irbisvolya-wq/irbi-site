const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture(search,saved){
 const source=fs.readFileSync('portal.js','utf8');const snippet=source.slice(source.indexOf('const authReturnUrl='),source.indexOf('function toggleMode'));
 const stored=new Map(saved?[['irbi.auth.next',saved]]:[]);const link={href:'',textContent:'',getAttribute(){return this.href;}};
 const ctx=vm.createContext({URL,URLSearchParams,location:{search,origin:'https://irbicleaning.com'},sessionStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},$:()=>link});vm.runInContext(snippet,ctx);
 return {emailReturn:vm.runInContext('authReturnUrl.href',ctx),link,stored};
}
test('confirmation and recovery use the configured exact redirect while retaining booking context in this tab',()=>{
 const f=fixture('?next='+encodeURIComponent('/booking.html?service=repair&rooms=4'));
 assert.equal(f.emailReturn,'https://irbicleaning.com/portal.html');assert.equal(f.link.href,'/booking.html?service=repair&rooms=4');
 const restored=fixture('',f.stored.get('irbi.auth.next'));assert.equal(restored.link.href,f.link.href);
});
test('external or unrelated return destinations are ignored',()=>{
 for(const next of ['https://other.example/booking.html','//other.example/booking.html','/finance.html']){
  const f=fixture('?next='+encodeURIComponent(next));assert.equal(f.emailReturn,'https://irbicleaning.com/portal.html');assert.equal(f.link.href,'');
 }
});
