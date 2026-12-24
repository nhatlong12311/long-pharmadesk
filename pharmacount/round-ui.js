'use strict';

globalThis.inventoryRoundUI = (() => {
  const outside = item => item.roundBase != null;
  const counted = (run, item) => Object.hasOwn(run.counts, item.id);
  const node = (tag, text) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  };
  function split(rows, key) {
    const map = new Map();
    for (const item of rows) {
      const name = key(item);
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(item);
    }
    return map;
  }
  const byShelf = rows => split(rows, item => item.roundShelf);
  const byWorker = rows => split(rows, item => item.roundWorker);
  const progress = (run, rows) => rows.filter(row => counted(run, row)).length + '/' + rows.length;
  const chosen = container => Array.from(container.querySelectorAll('input:checked'), el => el.value);

  function mount({current, rosterSync, display, canManage, canSwitch, onOpenInside, onOpenOutside, onFilter}) {
    const $ = id => document.getElementById(id);
    const rounds = globalThis.inventoryRounds, groupName = inventoryDashboard.groupName;
    const setup = $('roundSetup'), filter = $('roundFilter');
    setup.innerHTML = `
      <div class="ru-summary"><h2>Kiểm kê theo vị trí</h2><p id="roundTotals"></p>
        <p id="roundLocal"></p>
        <p id="roundNotice" role="alert"></p></div>
      <button type="button" id="roundOpenInside">Mở đợt Chẵn</button>
      <button type="button" id="roundOpenBoth" aria-haspopup="dialog" aria-controls="roundDialog">Mở cả hai đợt</button>
      <button type="button" id="roundOpenOutside" aria-haspopup="dialog" aria-controls="roundDialog">Mở đợt Lẻ</button>
      <button type="button" id="roundPick" aria-haspopup="dialog" aria-controls="roundChoice">Chọn đợt kiểm</button>
      <button type="button" id="roundAssignments" aria-haspopup="dialog" aria-controls="roundDialog">Xem phân công</button>
      <button type="button" id="roundDownload" class="secondary">Tải phân công Excel</button>`;
    filter.innerHTML = `
      <div class="ru-toggle" role="group" aria-label="Chọn đợt kiểm kê">
        <button type="button" id="roundInside">Chẵn · Trong nhà</button>
        <button type="button" id="roundOutside">Lẻ · Ngoài kệ</button>
      </div>
      <div id="roundSelectors">
        <select id="roundWorker" aria-label="Lọc theo người được phân công"></select>
        <select id="roundShelf" aria-label="Lọc theo kệ"></select>
      </div>
      <span id="roundProgress" role="status"></span>`;

    const picker = node('dialog');
    picker.id = 'roundChoice';
    picker.setAttribute('aria-labelledby','roundQuestion');
    picker.innerHTML = `
      <p id="roundRunName"></p>
      <h2 id="roundQuestion" tabindex="-1">Bạn đang kiểm đợt nào?</h2>
      <button type="button" id="chooseInside">
        <span>Chẵn · Trong nhà</span><small id="choiceInsideProgress"></small>
      </button>
      <button type="button" id="chooseOutside">
        <span>Lẻ · Ngoài kệ</span><small id="choiceOutsideProgress"></small>
      </button>
      <p>Bạn có thể đổi đợt ngay trên danh sách thuốc. Lựa chọn chỉ áp dụng trên màn hình này.</p>
      <button type="button" class="secondary" id="choiceCancel">Quay lại</button>`;
    document.body.append(picker);
    const dialog = node('dialog');
    dialog.id = 'roundDialog';
    dialog.setAttribute('aria-labelledby', 'roundTitle');
    dialog.innerHTML = `
      <header><h2 id="roundTitle" tabindex="-1"></h2>
        <button id="roundClose" type="button" class="secondary">Đóng</button>
      </header>
      <div class="ru-body">
        <section id="roundPeople" aria-labelledby="roundPeopleTitle"></section>
        <div id="roundForm">
          <fieldset><legend>Nhóm thuốc ngoài kệ</legend><div id="roundGroups" class="ru-choices"></div></fieldset>
          <label for="roundMethod">Cách phân công</label>
          <select id="roundMethod" aria-describedby="roundMethodHelp">
            <option value="sequential">Chia nối tiếp 1.1 → 1.2 → … theo A–Z</option>
            <option value="balanced">Chia đều từng kệ</option>
            <option value="shelf">Mỗi người một kệ</option>
            <option value="route">Theo thứ tự kệ và A–Z</option>
          </select>
          <p id="roundMethodHelp"></p>
          <fieldset id="roundSeparate" hidden>
            <legend>Ưu tiên Tủ lạnh và Trong nhà (Khác)</legend>
            <p id="roundSeparateInfo"></p>
            <div class="ru-team">
              <label>Người thứ nhất<select id="roundSpecialA"></select></label>
              <label>Người thứ hai<select id="roundSpecialB"></select></label>
              <label id="roundBackupLabel">Dự phòng<select id="roundSpecialBackup"></select></label>
            </div>
            <p id="roundSeparateLoad" role="status"></p>
          </fieldset>
        </div>
        <section id="roundPreview" aria-label="Bảng phân công"></section>
      </div>
      <footer>
        <div><p id="roundStatus" role="status"></p>
          <p id="roundWarning">Cả đội sẽ thấy tên người được phân công. Hãy kiểm tra nhóm thuốc và phân công trước khi mở đợt.</p>
        </div>
        <button id="roundConfirm" type="button" aria-describedby="roundWarning">Xác nhận mở đợt Lẻ</button>
        <button id="roundExport" type="button">Tải phân công Excel</button>
      </footer>`;
    document.body.append(dialog);
    const worker = $('roundWorker'), shelf = $('roundShelf');
    const staff = globalThis.inventoryRosterUI.mount({sync:rosterSync,choice,options,change:propose});
    const workers = $('roundWorkers'), groups = $('roundGroups'), method = $('roundMethod');
    const pair = [$('roundSpecialA'),$('roundSpecialB')];
    const preview = $('roundPreview'), status = $('roundStatus'), confirm = $('roundConfirm');
    let scope, marked = false, hasOutside = false, active = 'inside', busy = false, picked = false;
    const filters = new Map();
    let draftItems = null, proposal = [];

    function includes(item) {
      if (!marked) return true;
      if (active === 'inside') return !outside(item);
      return outside(item) && (!worker.value || item.roundWorker === worker.value)
        && (!shelf.value || item.roundShelf === shelf.value);
    }

    // Leave a live select and the user's chosen filters intact across count refreshes.
    function options(select, names, label) {
      const value = select.value;
      if (select.length === names.length+1 && names.every((name,i) => name === select.options[i+1].value)) return;
      select.replaceChildren(new Option(label,''), ...names.map(name => new Option(name,name)));
      select.value = names.includes(value) ? value : '';
    }
    function render() {
      const run = current(), items = run.items;
      const key = run.sessionId || run.localId || run;
      const outer = items.filter(outside), inner = items.filter(item => !outside(item));
      const available = outer.length > 0 || run.loadingRound === 'outside';
      const enabled = available || inner.some(item => item.roundInside);
      const changed = key !== scope || marked !== enabled || (hasOutside && !available);
      if (changed) {
        active = run.loadingRound === 'inside' ? 'outside' : 'inside';
        picked = !available || !!run.loadingRound;
        filters.clear();
        if (picker.open) picker.close();
        worker.replaceChildren();
        shelf.replaceChildren();
        $('roundNotice').textContent = '';
      }
      const manage = items.length && !run.closedAt && canManage();
      const start = manage && !enabled && run.source === 'local';
      const extend = manage && enabled && !available;
      if (dialog.open && dialog.dataset.mode!=='staff' &&
          (key !== scope || (draftItems ? !(extend || start) || draftItems !== items : !available))) {
        dialog.close();
        if (!busy && key === scope) $('roundNotice').textContent = 'Đợt kiểm kê đã thay đổi. Vui lòng mở lại bảng phân công.';
      }
      scope = key;
      marked = enabled;
      hasOutside = available;
      setup.hidden = !start && !marked;
      $('roundOpenInside').hidden = $('roundOpenBoth').hidden = !start;
      $('roundPick').hidden = !available;
      $('roundLocal').hidden = run.source !== 'local' || available || !!run.closedAt;
      $('roundLocal').textContent = 'Nếu kiểm nhiều máy, tạo đợt chung sau khi thiết lập và trước khi đếm.';
      $('roundOpenOutside').hidden = !extend;
      $('roundAssignments').hidden = $('roundDownload').hidden = !available;
      $('roundTotals').textContent = !marked ? 'Có thể kiểm Chẵn và Lẻ cùng lúc hoặc mở Lẻ sau khi bắt đầu Chẵn.'
        : 'Chẵn · Trong nhà ' + progress(run,inner) + (available ? ' | Lẻ · Ngoài kệ ' + progress(run,outer) : '');
      filter.hidden = !marked;
      if (!marked) return;
      $('roundInside').setAttribute('aria-pressed', active === 'inside');
      $('roundOutside').setAttribute('aria-pressed', active === 'outside');
      $('roundInside').disabled = run.loadingRound === 'inside';
      $('roundOutside').disabled = !available || run.loadingRound === 'outside';
      $('roundSelectors').hidden = active !== 'outside';
      if (available) {
        $('roundRunName').textContent = run.name;
        $('choiceInsideProgress').textContent = 'Đã kiểm ' + progress(run,inner) + ' dòng';
        $('choiceOutsideProgress').textContent = 'Đã kiểm ' + progress(run,outer) + ' dòng';
        options(worker, [...byWorker(outer).keys()], 'Tất cả người kiểm');
        options(shelf, [...byShelf(outer.filter(row => !worker.value || worker.value === row.roundWorker)).keys()], 'Tất cả kệ');
      }
      const loading = run.loadingRound === 'inside' ? 'Chẵn' : 'Lẻ';
      $('roundProgress').textContent = run.loadingRound ? 'Đang tải đợt ' + loading + '…'
        : 'Đã kiểm ' + progress(run, items.filter(includes)) + ' dòng';
    }
    // Each tab owns its navigation. Only assignments and counts are shared.
    function move(next) {
      picked = true;
      if (active === next) return;
      filters.set(active, {search:$('quickSearch').value,group:$('groupFilter').value,
        status:$('statusFilter').value,top:$('results').scrollTop});
      active = next;
    }
    function select(item) {
      if (!marked) return;
      move(outside(item) ? 'outside' : 'inside');
      if (active === 'outside') {
        if (worker.value !== item.roundWorker) worker.value = '';
        if (shelf.value !== item.roundShelf) shelf.value = '';
      }
      render();
    }
    function waitingForGuestChoice() {
      return hasOutside && !picked && document.body.classList.contains('guest-mode');
    }
    function change(next) {
      const first = !picked;
      if (waitingForGuestChoice()) {
        active = next;
        picked = true;
        onFilter();
        return;
      }
      // Signed-in members can cancel the picker and use the existing list.
      if (active === next) { picked=true; return; }
      if (!canSwitch()) return;
      const initial = first ? {search:$('quickSearch').value,group:$('groupFilter').value,
        status:$('statusFilter').value,top:0} : filters.get(next);
      move(next);
      render();
      onFilter(initial);
    }
    function ask(force = false) {
      if (!hasOutside || (picked && !force) || picker.open) return;
      $('choiceCancel').hidden = document.body.classList.contains('guest-mode') && !picked;
      picker.showModal();
      $('roundQuestion').focus();
    }
    // For large guest runs we know both positions exist before downloading
    // their catalogues. Do not change the current run until the read succeeds.
    let resolveGuest;
    function chooseForGuest(name) {
      $('roundRunName').textContent = name;
      $('choiceCancel').hidden = true;
      $('choiceInsideProgress').textContent = $('choiceOutsideProgress').textContent = '';
      picker.showModal();
      $('roundQuestion').focus();
      return new Promise(resolve => { resolveGuest = resolve; });
    }
    function choose(next) {
      picker.close();
      if (resolveGuest) {
        resolveGuest(next);
        resolveGuest = null;
        return;
      }
      change(next);
    }
    $('roundInside').onclick = () => change('inside');
    $('roundOutside').onclick = () => change('outside');
    $('chooseInside').onclick = () => choose('inside');
    $('chooseOutside').onclick = () => choose('outside');
    picker.oncancel = event => {
      event.preventDefault();
      if (!$('choiceCancel').hidden) $('choiceCancel').click();
    };
    $('choiceCancel').onclick = () => {
      picker.close();
      $('brandHome').click();
    };
    $('roundPick').onclick = () => { $('openCount').click(); ask(true); };
    worker.onchange = shelf.onchange = () => { render(); onFilter(); };
    function clearAssignmentFilter() {
      worker.value = shelf.value = '';
    }

    function choice(container, name, checked, note) {
      const label = node('label'), input = node('input'), copy = node('span',name);
      input.type = 'checkbox';
      input.value = name;
      input.checked = checked;
      if (note) copy.append(node('small',note));
      label.append(input,copy);
      container.append(label);
    }
    function title(item) {
      const {name,strength,unit} = display(item);
      return [name,strength,unit,item.lot && 'Lô '+item.lot].filter(Boolean).join(' · ');
    }
    const section = item => rounds.indoors(groupName(item)) ? 'Trong nhà (Khác)' : groupName(item);
    function breakdown(rows, names) {
      const assignments = byWorker(rows), shelves = byShelf(rows);
      const chips = node('div');
      chips.className = 'ru-shelves';
      for (const [name, batch] of shelves) chips.append(node('span',name+' · '+batch.length));
      const summaryText = rows.length+' dòng thuốc · '+assignments.size+' người · '+shelves.size+' kệ';
      preview.replaceChildren(node('h3',summaryText),chips);
      for (const person of names || assignments.keys()) {
        const batch = assignments.get(person) || [];
        const details = node('details'), summary = node('summary');
        const allocation = [...split(batch,section)].map(([name,group]) => name+' ('+group.length+')').join(' · ');
        const result = draftItems ? batch.length+' dòng' : 'Đã kiểm '+progress(current(),batch);
        summary.append(node('strong',person+' · '+result),node('small',allocation || 'Chưa được phân dòng thuốc'));
        details.append(summary);
        // Large catalogs need only the summary until a person is expanded.
        details.ontoggle = () => {
          if (!details.open || details.children.length > 1) return;
          const list = node('ol');
          for (const item of batch) list.append(node('li',section(item)+' · '+title(item)));
          details.append(list);
        };
        preview.append(details);
      }
      return names && names.length > assignments.size
        ? summaryText+' · '+(names.length-assignments.size)+' người chưa có việc' : summaryText;
    }
    function separateTeam(selected) {
      const included = selected.filter(rounds.special);
      $('roundSeparate').hidden = !included.length;
      $('roundSeparateLoad').textContent = '';
      if (!included.length) return [];
      $('roundSeparateInfo').textContent = 'Chọn hai người tham gia chỉ kiểm nhóm riêng ở đợt Lẻ. ' +
        (rosterSync?.session() ? 'Người dự phòng thay khi một trong hai người nghỉ.' : 'Có thể đổi người trước khi xác nhận.');
      return pair.map(select=>select.value);
    }
    function showLoad(rows, team) {
      if (!team.length) return;
      const loads = new Map([...byWorker(rows)].map(([name,batch])=>[name,batch.length]));
      const own = team.map(name=>loads.get(name)||0);
      const other = [...loads].filter(([name])=>!team.includes(name)).map(([,size])=>size);
      const range = values => Math.min(...values)===Math.max(...values) ? String(values[0]) :
        Math.min(...values)+'–'+Math.max(...values);
      const total = own[0]+own[1];
      $('roundSeparateLoad').textContent = 'Nhóm riêng có '+total+' thuốc, '+range(own)+' thuốc/người.'+
        (other.length ? ' Các kệ còn lại có '+(rows.length-total)+' thuốc, '+range(other)+' thuốc/người.' : '');
    }
    function propose() {
      if (!draftItems) return;
      const names = chosen(workers), selected = chosen(groups);
      const team = separateTeam(selected);
      $('roundMethodHelp').textContent = {
        sequential:'Xếp A–Z trong từng nhóm, từ 1.1 đến 3.3 rồi đến Dịch. Hết nhóm, lấy tiếp từ nhóm sau cho đủ phần mỗi người.',
        balanced:'Mỗi người nhận một phần thuốc ở từng kệ.',
        shelf:'Nếu số người ít hơn số kệ, một số người sẽ phụ trách nhiều kệ.',
        route:'Chia danh sách thành các đoạn liên tiếp theo kệ và thứ tự tên thuốc.'
      }[method.value];
      proposal = [];
      confirm.disabled = true;
      preview.replaceChildren();
      status.classList.remove('ru-ready');
      status.textContent = staff.reading() ? 'Đang đọc danh sách…' : !names.length ? 'Chọn người tham gia kiểm.' : !selected.length ? 'Chọn ít nhất một nhóm thuốc.' : '';
      if (status.textContent) return;
      try {
        const rows = rounds.allocate(draftItems,selected,names,display,method.value,{people:team});
        showLoad(rows,team);
        status.textContent = breakdown(rows,names);
        proposal = rows;
        confirm.disabled = !rows.length;
        status.classList.add('ru-ready');
      } catch (error) { status.textContent = error.message; }
    }
    groups.onchange = method.onchange = propose;

    function open(mode) {
      if(dialog.open || busy)return;
      dialog.dataset.mode=mode;
      const configure=mode==='setup', managing=mode==='staff';
      const run = current();
      draftItems = configure ? run.items : null;
      const setupTitle=marked ? 'Mở đợt Lẻ · Ngoài kệ' : 'Mở cả hai đợt · Phân công Lẻ';
      $('roundTitle').textContent = managing ? 'Quản lý nhân sự' : configure ? setupTitle : 'Phân công đợt Lẻ';
      confirm.textContent = marked ? 'Xác nhận mở đợt Lẻ' : 'Xác nhận mở cả hai đợt';
      $('roundWarning').textContent = (!marked && Object.keys(run.counts).length
        ? 'Số đếm hiện có được giữ ở Trong nhà. ' : '') +
        'Cả đội sẽ thấy tên người kiểm. Phân công được cố định sau khi mở đợt.';
      $('roundForm').hidden = confirm.hidden = $('roundWarning').hidden = !configure;
      $('roundExport').hidden = mode!=='view';
      preview.hidden=dialog.querySelector('footer').hidden=managing;
      // The standalone editor uses the same priority fields, independent of
      // selected medicine groups or the presence of an inventory.
      const separate=$('roundSeparate');
      if(managing){
        $('roundBulk').before(separate);
        separate.hidden=false;
        $('roundSeparateInfo').textContent='Chọn hai người phụ trách. Người dự phòng thay khi một người nghỉ.';
        $('roundSeparateLoad').textContent='';
      } else $('roundForm').append(separate);
      status.classList.remove('ru-ready');
      status.textContent = '';
      if (configure) {
        groups.replaceChildren();
        const batches = split(run.items,groupName);
        for (const name of [...batches.keys()].sort(globalThis.pharmaGroups?.order)) {
          choice(groups,name,rounds.defaults(name),rounds.shelf(name)+' · '+batches.get(name).length+' dòng'+(rounds.special(name)?' · Riêng':''));
        }
        method.value = 'sequential';
      }
      const rows=mode==='view' ? assignedRows() : [];
      dialog.showModal();
      staff.open(mode,rows,run);
      if (mode==='view') breakdown(rows);
      dialog.querySelector('.ru-body').scrollTop = 0;
      $('roundTitle').focus();
    }
    $('roundOpenBoth').onclick = $('roundOpenOutside').onclick = () => open('setup');
    $('roundAssignments').onclick = () => open('view');
    function pending(value) {
      busy = $('roundClose').disabled = $('roundPeople').inert = $('roundForm').inert = value;
      confirm.disabled = value || !proposal.length;
    }
    async function close() {
      if(busy)return;
      pending(true);
      try { if(await staff.finish())dialog.close(); }
      finally {pending(false);}
    }
    $('roundClose').onclick = close;
    dialog.oncancel = event => { event.preventDefault(); void close(); };
    function clear() {
      staff.reset();
      preview.replaceChildren();
      proposal = [];
      draftItems = null;
    }
    function resetAccount() {
      if(dialog.open)dialog.close();
      staff.forgetTemporary();
      clear();
    }
    dialog.onclose = () => {if(!dialog.open)clear();};

    $('roundOpenInside').onclick = async () => {
      const button = $('roundOpenInside');
      button.disabled = true;
      $('roundNotice').textContent = '';
      try { await onOpenInside(); }
      catch (error) { $('roundNotice').textContent = error.message; }
      finally { button.disabled = false; render(); }
    };
    confirm.onclick = async () => {
      render();
      if (busy || !dialog.open || !draftItems || !proposal.length) return;
      pending(true);
      status.classList.remove('ru-ready');
      status.textContent = 'Đang mở đợt…';
      try {
        if(!await staff.finish() || !dialog.open || !draftItems || !proposal.length) {
          if(dialog.open)propose();
          return;
        }
        const saved = await onOpenOutside(proposal);
        if (saved !== false) dialog.close();
        else status.textContent = 'Chưa mở đợt Lẻ. Kiểm tra lại trước khi thử lại.';
      } catch (error) { status.textContent = error.message; }
      finally {
        pending(false);
        render();
      }
    };

    // Shared runs can be delivered in lexicographic ID order. Restore the assigned route.
    const assignedRows = () => current().items.filter(outside).sort((a,b) => a.id.localeCompare(b.id,'vi',{numeric:true}));
    $('roundDownload').onclick = $('roundExport').onclick = () => {
      try {
        if (!globalThis.XLSX) throw Error('Chưa tải được công cụ xuất Excel. Vui lòng tải lại trang.');
        const book = XLSX.utils.book_new(), run = current(), rows = assignedRows();
        function append(name, records, widths) {
          const sheet = XLSX.utils.json_to_sheet(records);
          sheet['!cols'] = widths.map(wch => ({wch}));
          sheet['!autofilter'] = {ref:sheet['!ref']};
          XLSX.utils.book_append_sheet(book,sheet,name);
        }
        append('Phân công',rows.map((item,i) => {
          const {name,strength,unit} = display(item);
          return {'STT':i+1,'Người kiểm':item.roundWorker,'Kệ':item.roundShelf,'Nhóm thuốc':groupName(item),
            'Mã dược':item.code,'Tên thuốc':name,'Hàm lượng':strength,'ĐVT':unit,'Lô':item.lot,
            'Trạng thái':counted(run,item)?'Đã kiểm':'Chưa kiểm'};
        }),[8,28,18,25,18,48,25,12,18,18]);
        for (const [label,batches] of [['Người kiểm',byWorker(rows)],['Kệ',byShelf(rows)]]) {
          append(label,[...batches].map(([name,batch]) => ({[label]:name,'Số dòng':batch.length,
            'Đã kiểm':batch.filter(item=>counted(run,item)).length})),[32,14,14]);
        }
        XLSX.writeFile(book,'PharmaCount_Phan_cong_dot_Le.xlsx');
      } catch (error) { (dialog.open ? status : $('roundNotice')).textContent = error.message; }
    };
    render();
    return {render, resetAccount, openRoster:()=>open('staff'), phase:() => active, includes, select, ask, chooseForGuest, waitingForGuestChoice, clearAssignmentFilter};
  }
  return {mount};
})();
