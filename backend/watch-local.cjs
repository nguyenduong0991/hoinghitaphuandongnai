// node backend/watch-local.cjs [--once]  (Node 20+)
const {setTimeout:wait}=require('node:timers/promises');
const web='http://127.0.0.1:8080', api='http://127.0.0.1:3001/api';
const checks=[
 [web+'/',s=>s.includes('publicEventList') && s.includes('voice-local.js')],
 [web+'/login.html',s=>/<form/i.test(s)],
 [web+'/map-public.html',s=>/map/i.test(s)],
 [web+'/assets/js/public-home.js',s=>s.includes('/public/conferences')],
 [web+'/assets/js/voice-local.js',s=>s.includes('processLocally')],
 [api+'/health',s=>{const j=JSON.parse(s);return !!j && typeof j==='object' && (j.success===true || ['ok','healthy'].includes(j.status))}],
 [api+'/public/conferences',s=>Array.isArray(JSON.parse(s)?.data)]
];
async function check([url,valid]){
 for(let i=0;i<2;i++){
  try{
   const res=await fetch(url,{signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!res.ok)throw Error('HTTP '+res.status);
   if(!valid(await res.text()))throw Error('Sai nội dung');
   return '';
  }catch(e){
   if(i)return url+' '+(e instanceof SyntaxError?'JSON lỗi':e.message);
   await wait(1200);
  }
 }
}
async function run(){
 let last;
 do{
  const issues=(await Promise.all(checks.map(check))).filter(Boolean).join('\n');
  if(issues!==last)console.log(new Date().toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}),issues?'\x07CẢNH BÁO\n'+issues:'Đạt 7 kiểm tra');
  last=issues;
  if(process.argv.includes('--once')){process.exitCode=issues?1:0;return}
  await wait(60000);
 }while(true)
}
run();
