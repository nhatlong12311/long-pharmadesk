'use strict';

// The editable roster is personal. The round only receives the chosen names
// through inventoryRounds.allocate. Nothing here is stored on an inventory.
globalThis.inventoryRosterUI = (() => {
  function mount({sync,change,choice,options}) {
    const $=id=>document.getElementById(id);
    const root=$('roundPeople'),dialog=$('roundDialog');
    root.innerHTML=`
      <div class="ru-people-heading">
        <h3 id="roundPeopleTitle">Người kiểm</h3>
        <span id="roundRosterCount"></span>
      </div>
      <p id="roundRosterStatus" role="status"></p>
      <div class="ru-staff-actions">
        <button type="button" class="secondary" id="roundRosterRetry" hidden>Thử lưu lại</button>
        <button type="button" class="secondary" id="roundRosterReload" hidden>Tải lại từ tài khoản</button>
        <button type="button" class="secondary" id="roundRosterCopy" hidden>Lưu người kiểm từ đợt này</button>
      </div>
      <fieldset id="roundStaffEdit" aria-labelledby="roundPeopleTitle">
        <p id="roundHelp"></p>
        <details id="roundRosterTools">
          <summary>Chỉnh danh sách nhân sự</summary>
          <div class="ru-staff-tools">
            <label for="roundRosterName">Thêm người kiểm</label>
            <div class="ru-staff-row">
              <input type="text" id="roundRosterName" maxlength="120" placeholder="Họ và tên" autocomplete="off">
              <button type="button" id="roundAddWorker">Thêm</button>
            </div>
            <div id="roundRemoveRow">
              <label for="roundRosterRemoveName">Xóa khỏi danh sách</label>
              <div class="ru-staff-row">
                <select id="roundRosterRemoveName"></select>
                <button type="button" id="roundRemoveWorker" class="secondary">Xóa</button>
              </div>
            </div>
            <label for="roundRoster">Nhập danh sách từ Excel</label>
            <input type="file" accept=".xlsx,.xls,.xlsm" aria-describedby="roundHelp" id="roundRoster">
            <small>Sheet2 cần cột Họ và tên và Tham gia kiểm. Dấu X chọn sẵn người tham gia.</small>
          </div>
        </details>
        <p id="roundRosterError" role="alert"></p>
        <div class="ru-staff-actions" id="roundBulk" hidden>
          <button type="button" class="secondary" id="roundCheckAll">Chọn tất cả</button>
          <button type="button" class="secondary" id="roundUncheckAll">Bỏ chọn tất cả</button>
        </div>
        <div id="roundWorkers" class="ru-choices"></div>
      </fieldset>`;
    const workers=$('roundWorkers'),file=$('roundRoster'),edit=$('roundStaffEdit'),tools=$('roundRosterTools');
    const info=$('roundRosterStatus'),error=$('roundRosterError'),copy=$('roundRosterCopy');
    const add=$('roundRosterName'),remove=$('roundRosterRemoveName');
    const retry=$('roundRosterRetry'),reload=$('roundRosterReload');
    const pair=[$('roundSpecialA'),$('roundSpecialB')],backup=$('roundSpecialBackup');
    const selected=()=>Array.from(workers.querySelectorAll('input:checked'),el=>el.value);
    const checkboxes=()=>Array.from(workers.querySelectorAll('input'));
    // An unsigned user may prepare a roster in this tab before importing
    // medicines. Never persist that draft or carry it to a signed-in account.
    let active=null,priority=[],temporary=null;
    const valid=s=>s && s===active && s.ctx===(sync?.session()||null) && dialog.open;

    function message(text,kind='') {
      info.textContent=text;
      info.dataset.kind=kind;
      retry.hidden=kind!=='failed';
      reload.hidden=!['failed','conflict','offline'].includes(kind);
    }
    function saved(roster) {
      message(roster ? 'Đã lưu '+roster.names.length+' người vào tài khoản.' :
        'Chưa có danh sách. Thêm tên hoặc nhập Excel một lần để lưu vào tài khoản.','saved');
    }
    function lock(value) {
      edit.disabled=file.disabled=value;
      for(const select of pair)select.disabled=value;
      backup.disabled=value || !pair.every(select=>select.value);
    }
    function team() {
      const names=selected();
      const ranked=priority.filter(name=>names.includes(name));
      for(const [i,select] of pair.entries()) {
        options(select,names,'Chọn người kiểm');
        select.value=ranked[i]||'';
      }
      showBackup(names);
    }
    function showBackup(names,manual=false) {
      const previous=backup.value;
      const available=names.filter(name=>!pair.some(select=>select.value===name));
      options(backup,available,'Không chọn');
      backup.disabled=edit.disabled || !pair.every(select=>select.value);
      // A manual substitution keeps the previous reserve, including an
      // intentionally blank slot. Swapping in the reserve frees that slot.
      if(!pair.every(select=>select.value))backup.value='';
      else backup.value=manual && (!previous || available.includes(previous)) ?
        previous : priority.find(name=>available.includes(name))||'';
    }
    function refresh() {
      const count=checkboxes().length;
      $('roundRosterCount').textContent=count ? selected().length+'/'+count+' tham gia' : '';
      $('roundBulk').hidden=$('roundRemoveRow').hidden=!count;
      if(!count)tools.open=true;
      team();
      change();
    }
    function display(roster) {
      const names=roster?.names||[];
      priority=roster?.priority||[];
      workers.replaceChildren();
      for(const name of names)choice(workers,name,roster.selected.includes(name));
      options(remove,names,'Chọn người cần xóa');
      remove.value=add.value=file.value=error.textContent='';
      refresh();
    }
    function snapshot() {
      const names=checkboxes().map(input=>input.value);
      return names.length ? {names,selected:selected(),priority:[...priority]} : null;
    }

    // Coalesce checkbox changes while previous account requests are in flight.
    // A close or a confirmation flushes the newest selection before continuing.
    async function drain(s) {
      while(valid(s) && s.dirty && !s.blocked) {
        const revision=s.revision,roster=snapshot();
        try {
          await sync.save(s.ctx,roster);
          if(!valid(s))return;
          if(s.revision===revision) {
            s.dirty=false;
            saved(roster);
          }
        } catch(e) {
          if(!valid(s))return;
          s.blocked=e.code==='ROSTER_CONFLICT';
          message('Chưa lưu. '+e.message,s.blocked?'conflict':'failed');
          return;
        }
      }
    }
    function flush(s) {
      clearTimeout(s.timer);
      if(!s.task)s.task=drain(s).finally(()=>{s.task=null});
      return s.task;
    }
    function changed() {
      const s=active;
      if(!valid(s))return;
      error.textContent='';
      if(!s.ctx){temporary=snapshot();return;}
      s.dirty=true;
      ++s.revision;
      if(s.blocked)return;
      message('Đang lưu nhân sự vào tài khoản…');
      clearTimeout(s.timer);
      s.timer=setTimeout(()=>void flush(s),350);
    }
    function participation() {
      refresh();
      changed();
    }
    workers.onchange=participation;
    for(const [id,value] of [['roundCheckAll',true],['roundUncheckAll',false]]) {
      $(id).onclick=()=>{
        for(const input of checkboxes())input.checked=value;
        participation();
      };
    }
    for(const select of [...pair,backup])select.onchange=()=>{
      const present=selected();
      if(active?.managing && select!==backup && pair[0].value && pair[0].value===pair[1].value){
        // Choosing the other person's slot swaps their order in the editor.
        const previous=priority.filter(name=>present.includes(name));
        const other=pair.find(input=>input!==select);
        other.value=previous[pair.indexOf(select)]||'';
      }
      const people=pair.map(el=>el.value).filter(Boolean);
      if(people.length===2 && people[0]===people[1]){backup.disabled=true;change();return;}
      if(select!==backup)showBackup(present,true);
      const top=[...people,backup.value].filter(Boolean);
      // Keep temporarily absent people and any further Excel alternates.
      const tail=priority.filter(name=>present.includes(name)).slice(3);
      const rest=priority.filter(name=>!present.includes(name)||tail.includes(name));
      priority=[...new Set([...top,...rest])];
      if(active?.managing)team();
      changed();
      change();
    };

    $('roundAddWorker').onclick=()=>{
      if(!valid(active)||edit.disabled)return;
      const name=add.value.trim().normalize('NFC');
      if(!name){error.textContent='Nhập họ và tên người kiểm.';add.focus();return;}
      const item=snapshot()||{names:[],selected:[],priority:[]};
      item.names.push(name);
      item.selected.push(name);
      try {
        display(globalThis.inventoryRosterSync.validate(item));
        changed();
        add.focus();
      } catch(e){error.textContent=e.message;}
    };
    add.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('roundAddWorker').click();}
    };
    $('roundRemoveWorker').onclick=()=>{
      if(!valid(active)||edit.disabled)return;
      const name=remove.value;
      if(!name){error.textContent='Chọn người cần xóa khỏi danh sách.';return;}
      if(!window.confirm('Xóa '+name+' khỏi danh sách nhân sự? Các đợt đã mở vẫn giữ nguyên phân công.'))return;
      const roster=snapshot();
      for(const field of ['names','selected','priority'])roster[field]=roster[field].filter(n=>n!==name);
      display(roster.names.length ? roster : null);
      changed();
    };
    file.onchange=async()=>{
      const s=active,upload=file.files[0];
      if(!valid(s)||!upload||edit.disabled)return;
      file.value='';
      error.textContent='';
      s.importing=true;
      lock(true);
      change();
      try {
        if(!globalThis.XLSX)throw Error('Chưa tải được công cụ đọc Excel. Vui lòng tải lại trang.');
        const bytes=await upload.arrayBuffer();
        if(!valid(s))return;
        const book=XLSX.read(bytes,{type:'array',sheets:['Sheet2']});
        const data=inventoryRounds.rosterDetails(book,XLSX,!!s.ctx || s.managing);
        const roster=globalThis.inventoryRosterSync.validate({...data,selected:data.selected||data.names});
        const old=snapshot();
        if(old && JSON.stringify(old)!==JSON.stringify(roster) &&
          !window.confirm('Thay danh sách '+old.names.length+' người bằng '+roster.names.length+' người từ Excel? Các đợt đã mở vẫn giữ nguyên.'))return;
        display(roster);
        tools.open=false;
        changed();
      } catch(e){if(valid(s))error.textContent=e.message;}
      finally{if(valid(s)){s.importing=false;lock(false);change();}}
    };

    async function load(s) {
      s.loading=true;
      lock(true);
      message('Đang tải nhân sự từ tài khoản…');
      change();
      try {
        const roster=await sync.read(s.ctx);
        if(!valid(s))return;
        s.blocked=s.dirty=false;
        display(roster);
        tools.open=!roster;
        saved(roster);
      } catch(e) {
        if(!valid(s))return;
        s.blocked=true;
        message(e.message+' Có thể chia tạm cho đợt này, thay đổi chưa được lưu.','offline');
      } finally {
        if(valid(s)){s.loading=false;lock(false);change();}
      }
    }
    reload.onclick=()=>{
      const s=active;
      if(!valid(s)||s.task||s.loading||s.importing)return;
      if(s.dirty&&!window.confirm('Bỏ thay đổi chưa lưu và tải danh sách từ tài khoản?'))return;
      void load(s);
    };
    retry.onclick=()=>{if(valid(active))changed();};

    // Existing runs have no stored roster, only their immutable assigned rows.
    async function copyFromRun(s,rows) {
      if(!valid(s)||copy.disabled)return;
      copy.disabled=true;
      message('Đang kiểm tra danh sách trên tài khoản…');
      try {
        const roster=inventoryRounds.rosterFromAssignments(rows);
        const previous=await sync.read(s.ctx);
        if(!valid(s))return;
        if(previous && !window.confirm('Thay danh sách '+previous.names.length+' người trên tài khoản bằng '+roster.names.length+' người đã nhận thuốc trong đợt này?')){
          message('Đã giữ danh sách trên tài khoản.');
          return;
        }
        await sync.save(s.ctx,roster);
        if(valid(s)){message('Đã lưu '+roster.names.length+' người được phân công vào tài khoản.','saved');copy.hidden=true;}
      } catch(e){if(valid(s))message('Chưa lưu. '+e.message,'error');}
      finally{if(valid(s))copy.disabled=false;}
    }
    function reset() {
      if(active)clearTimeout(active.timer);
      active=null;
      priority=[];
      workers.replaceChildren();
      for(const select of [...pair,backup,remove])select.replaceChildren();
      copy.onclick=null;
      copy.hidden=true;
      $('roundRosterCount').textContent=add.value=file.value=error.textContent='';
      message('');
    }
    function open(mode,rows,run) {
      reset();
      const ctx=sync?.session()||null;
      const managing=mode==='staff',view=mode==='view';
      const s=active={ctx,revision:0,managing};
      const canCopy=ctx && (run.source==='local'||run.ownerId===ctx.id);
      root.hidden=view && !canCopy;
      edit.hidden=view;
      if(view) {
        if(canCopy) {
          copy.hidden=copy.disabled=false;
          copy.onclick=()=>{s.task=copyFromRun(s,rows).finally(()=>{s.task=null;});};
          message('Dùng lại những người đã nhận thuốc trong đợt này cho lần kiểm sau.');
        }
        return;
      }
      tools.querySelector('summary').textContent=managing ? 'Thêm, xóa hoặc nhập từ Excel' : 'Chỉnh danh sách nhân sự';
      $('roundHelp').textContent=ctx ?
        (managing ? 'Lựa chọn tự lưu cho lần phân công tới. Các đợt đã mở giữ nguyên.' :
          'Tích người tham gia. Lựa chọn và thứ tự ưu tiên sẽ tự lưu.') :
        'Đăng nhập trước khi chỉnh để lưu theo tài khoản. Danh sách tạm trong thẻ này sẽ mất khi tải lại hoặc đăng nhập.';
      lock(false);
      tools.open=!ctx && !temporary;
      display(ctx ? null : temporary);
      if(ctx)void load(s);
    }
    async function finish() {
      const s=active;
      if(!valid(s))return false;
      if(s.dirty && !s.blocked)await flush(s);
      else if(s.task)await s.task;
      return valid(s) && (!s.dirty || window.confirm('Danh sách nhân sự chưa lưu được vào tài khoản. Vẫn tiếp tục và bỏ thay đổi chưa lưu cho lần sau?'));
    }
    return {open,reset,finish,forgetTemporary:()=>{temporary=null;},reading:()=>active?.importing||active?.loading};
  }
  return {mount};
})();
