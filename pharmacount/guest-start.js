// Let guests type while the SDK and catalogue load. A submit during startup
// stays on this page and resumes once, after the real handler is installed.
(()=>{
 'use strict';
 if(!new URLSearchParams(location.search).has('guest'))return;
 const panel=document.getElementById('guestPanel'),form=document.getElementById('guestForm');
 const button=document.getElementById('guestSubmit'),status=document.getElementById('guestStatus');
 document.body.classList.add('guest-mode');
 panel.classList.remove('hidden');
 form.onsubmit=event=>{
  event.preventDefault();
  if(button.disabled)return;
  status.textContent='Đang tải chức năng kiểm kê…';
  button.disabled=true;
  const field=document.getElementById('guestName'),name=field.value;
  const earlySubmit=form.onsubmit;
  document.addEventListener('DOMContentLoaded',()=>{
   button.disabled=false;
   if(form.onsubmit===earlySubmit){
    status.textContent='Chưa tải đủ chức năng kiểm kê. Hãy kiểm tra mạng và mở lại link.';
   }else if(field.value===name)form.requestSubmit();
   else status.textContent='Tên đã thay đổi. Bấm Vào kiểm kê khi sẵn sàng.';
  },{once:true});
 };
})();
