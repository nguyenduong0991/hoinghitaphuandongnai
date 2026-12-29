(() => {
 const Engine = window.SpeechRecognition || window.webkitSpeechRecognition;
 const terms = ['trợ giúp pháp lý','trợ giúp viên pháp lý','Đồng Nai','báo cáo viên','hội nghị','tố tụng','quyền sử dụng đất','bào chữa','Ủy ban nhân dân','Sở Tư pháp'];
 let active;
 for(const id of ['publicRequesterQuestion','attendeeConsultationSituation']){
  const field=document.getElementById(id);
  if(!field)continue;
  const bar=document.createElement('div');
  bar.className='my-2';
  field.after(bar);
  const note=document.createElement('span');
  note.setAttribute('role','status');
  bar.append(note);
  const fallback='Chưa hỗ trợ nhận giọng tiếng Việt tại máy. Bạn có thể gõ trực tiếp.';
  if(!window.isSecureContext || !Engine || !('processLocally' in Engine.prototype)){
   note.textContent=fallback;
   continue;
  }
  function button(label){
   const el=document.createElement('button');
   el.type='button';
   el.className='btn btn-sm btn-outline-primary me-2';
   el.textContent=label;
   bar.insertBefore(el,note);
   return el;
  }
  const start=button('Đọc tiếng Việt');
  const key='tgpl.voice.weights.1';
  function weights(){
   try{return JSON.parse(localStorage.getItem(key))||{}}catch{return {}}
  }
  if('phrases' in Engine.prototype && window.SpeechRecognitionPhrase){
   button('Ghi nhớ thuật ngữ đã sửa').onclick=()=>{
    const w=weights();
    let count=0;
    terms.forEach((term,i)=>{
     if(field.value.toLowerCase().includes(term.toLowerCase())){
      w[i]=Math.min(6,(Number(w[i])||2)+1);
      count++;
     }
    });
    try{
     localStorage.setItem(key,JSON.stringify(w));
     note.textContent='Đã tăng ưu tiên cho '+count+' cụm trong danh mục trên máy này.';
    }catch{note.textContent='Không lưu được tùy chỉnh.'}
   };
   button('Đặt lại từ ưu tiên').onclick=()=>{
    try{localStorage.removeItem(key);note.textContent='Đã đặt lại.'}catch{note.textContent='Không thể đặt lại.'}
   };
  }
  let session;
  function cancel(){
   if(!session)return;
   const old=session;
   session=active=null;
   old.abort();
   start.textContent='Đọc tiếng Việt';
   note.textContent='Đã ngừng.';
  }
  field.form?.addEventListener('reset',cancel);
  field.form?.addEventListener('submit',cancel);
  field.closest('.modal')?.addEventListener('hide.bs.modal',cancel);
  window.addEventListener('pagehide',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
  start.onclick=()=>{
   if(session){session.stop();return}
   if(active){note.textContent='Hãy dừng ô đang đọc trước.';return}
   try{
    const r=new Engine();
    r.lang='vi-VN';
    r.processLocally=true;
    if(r.processLocally!==true)throw Error();
    r.continuous=true;
    r.interimResults=false;
    if('phrases' in r && window.SpeechRecognitionPhrase){
     const w=weights();
     r.phrases=terms.map((t,i)=>new SpeechRecognitionPhrase(t,Number(w[i])||2));
    }
    let next=0,failed=false;
    r.onresult=e=>{
     if(session!==r || failed)return;
     for(;next<e.results.length;next++){
      const item=e.results[next];
      if(!item.isFinal)break;
      const value=(field.value+' '+item[0].transcript.trim()).trimStart();
      if(field.maxLength>=0 && value.length>field.maxLength){
       failed=true;
       note.textContent='Ô đã đầy. Chưa thêm câu cuối.';
       r.stop();return;
      }
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
     }
    };
    r.onerror=e=>{
     if(session!==r)return;
     failed=true;
     note.textContent=e.error==='not-allowed'?'Chưa được phép dùng micro.':fallback;
    };
    r.onend=()=>{
     if(session!==r)return;
     active=session=null;
     start.textContent='Đọc tiếng Việt';
     if(!failed)note.textContent='Đã dừng. Hãy kiểm tra nội dung trước khi gửi.';
    };
    active=session=r;
    note.textContent='Đang bật micro tại máy…';
    r.onstart=()=>{if(session===r)note.textContent='Đang nghe…'};
    start.textContent='Dừng đọc';
    r.start();
   }catch{
    session=active=null;
    start.textContent='Đọc tiếng Việt';
    note.textContent=fallback;
   }
  };
 }
})();