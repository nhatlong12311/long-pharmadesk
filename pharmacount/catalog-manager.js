'use strict';

globalThis.inventoryCatalogManager = (() => {
  const text = s => String(s ?? '').trim();
  const key = s => text(s).toUpperCase();
  const searchKey = s => text(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/đ/g,'d').replace(/\s+/g,' ');
  const counted = (run,item) => Object.hasOwn(run.counts,item.id);

  // Keep a reference to each original item until the local transaction commits.
  // A group edit never reimports a workbook or recalculates a saved pack.
  function apply(run,change) {
    if (run.source !== 'local' || run.closedAt) throw Error('Chỉ sửa được đợt cục bộ đang mở.');
    const model = globalThis.inventoryGroupPlan.create(run.groupPlan,run.items);
    if (change.type === 'deleteDrug') {
      const item = run.items.find(row => row.id === change.id);
      if (!item) throw Error('Không tìm thấy dòng thuốc.');
      if (item.roundBase || run.items.some(row=>row.roundBase===item.id))
        throw Error('Thuốc đã có trong phân công kiểm lẻ. Hãy giữ dòng này để đối chiếu hai đợt.');
      if (counted(run,item)) throw Error('Thuốc đã kiểm được giữ lại để bảo toàn số đếm.');
      return {...run,items:run.items.filter(row => row.id !== item.id)};
    }
    if (change.type !== 'addDrug') {
      const {plan,items} = model.edit(change);
      return {...run,groupPlan:plan,items};
    }
    const code = key(change.code), name = text(change.drugName), unit = text(change.unit);
    if (!code || !name || !unit) throw Error('Hãy nhập mã dược, tên thuốc và đơn vị tính.');
    const stock = text(change.stock) ? Number(change.stock) : null;
    if (stock !== null && (!Number.isSafeInteger(stock) || stock < 0))
      throw Error('Tồn máy phải là số nguyên không âm hoặc để trống.');
    const existing = run.items.some(row => key(row.code) === code);
    if (existing) throw Error('Mã dược đã có trong đợt này. Chọn Đổi nhóm để chuyển thuốc.');
    // Avoid creating a second row for an alias already included in a merged balance.
    const active = new Set(run.items.map(row => key(row.code)));
    const combined = run.nxtReport?.rows?.find(row => row.sourceCount &&
      row.codes.some(member => active.has(key(member))) &&
      (row.codes.some(member => key(member) === code) ||
       (searchName(row.label) === searchName(name) && searchName(row.unit) === searchName(unit) &&
        (row.strength === undefined || (row.strength && searchName(row.strength) === searchName(change.strength))))));
    if (combined)
      throw Error('Thuốc đã được gộp vào mã '+key(combined.code)+' trong báo cáo tồn kho.');
    const known = globalThis.pharmaCatalog?.find({code});
    if (known && (searchKey(known.unit) !== searchKey(unit) || searchName(known.name) !== searchName(name) ||
        searchName(known.strength) !== searchName(change.strength)))
      throw Error('Mã này có sẵn trong danh mục chung. Hãy chọn đúng thuốc từ Tất cả mã.');
    const {plan} = model.edit({type:'assign',code,name:change.name});
    const strength = text(change.strength);
    const row = {
      ...(run.items.some(item=>item.roundInside)?{roundInside:true}:{}),
      id:'manual_'+crypto.randomUUID(),name,code,unit,strength,inventoryGroup:change.name,
      lot:'',expiry:'',shelf:'Thêm thủ công',stock,packText:'',pack:[{name:'Đơn vị lẻ',factor:1}],
      raw:{'Mã dược':code,'Tên thuốc':name,'ĐVT':unit,'Phân nhóm':change.name}
    };
    const prepared = globalThis.pharmaCatalog?.prepare(row) ?? row;
    return {...run,groupPlan:plan,items:[...run.items,prepared]};
  }

  const searchName = s => text(s).normalize('NFC').toLowerCase().replace(/\s+/g,' ');

  function mount({current,display,save,sync}) {
    const $ = id => document.getElementById(id);
    const dialog = $('catalogManager'), list = $('catList'), form = $('catForm');
    const search = $('catSearch'), filter = $('catFilter'), scope = $('catScope');
    const size = 30;
    let run, snapshot, model, readOnly, tab, page, editing, busy = false;
    let medicines, available, assigned, rules;
    const plan=()=>readOnly ? null : sync ? sync.planFor(run) : run.groupPlan;

    function status(message = '',error = false) {
      $('catStatus').textContent = message;
      $('catStatus').classList.toggle('cm-error',error);
    }

    function refresh() {
      snapshot = run.items;
      readOnly = run.source !== 'local' || !!run.closedAt;
      rules=plan();
      model = globalThis.inventoryGroupPlan.create(rules,snapshot);
      assigned = new Map(rules?.assignments);
      medicines = snapshot.filter(item=>!item.roundBase).map(item => entry(item,display(item),true));
      available = null;
      const selected = filter.value;
      filter.replaceChildren(new Option('Tất cả nhóm',''),...model.labels.map(label=>new Option(label,label)));
      if (model.labels.includes(selected)) filter.value = selected;
      scope.hidden = readOnly;
      $('catInfo').textContent = readOnly
        ? 'Đợt chung chỉ cho xem danh mục. Hãy chỉnh nhóm ở đợt cục bộ trước khi tạo đợt chung mới.'
        : sync?.session() ? 'Phân nhóm theo tài khoản áp dụng khi nhập TON KHO MAU. Thêm hoặc xóa thuốc chỉ thay đổi đợt này.'
        : 'Đăng nhập để dùng phân nhóm trên máy khác. Hiện các thay đổi được lưu trên trình duyệt này.';
    }

    function entry(item,profile,inRun) {
      const code = key(item.code);
      const title = [profile.name,profile.strength].filter(Boolean).join(' ');
      const group = inRun ? globalThis.pharmaGroups.forItem(item) : model.info(code);
      return {item,code,title,group,inRun,unit:profile.unit,search:searchKey([code,title,item.name,item.lot].join(' '))};
    }

    function allCodes() {
      if (available) return available;
      const seen = new Set(medicines.map(row=>row.code));
      available = [...medicines];
      for (const data of globalThis.pharmaCatalog?.entries() ?? []) {
        if (seen.has(key(data.code))) continue;
        seen.add(key(data.code));
        available.push(entry(data,display(data),false));
      }
      for (const [code] of assigned) {
        if (!seen.has(code)) available.push(entry({code},{name:code},false));
      }
      return available;
    }

    function node(tag,content,className) {
      const el=document.createElement(tag);
      if (content) el.textContent=content;
      if (className) el.className=className;
      return el;
    }
    function row(title,description,label) {
      const el=node('div','','cm-row'), primary=node('div','','cm-copy'), actions=node('div','','cm-controls');
      primary.append(node('strong',title));
      if (description) primary.append(node('small',description));
      if (label) primary.append(node('span',label,'cm-chip'));
      el.append(primary,actions);
      list.append(el);
      return (name,fn,danger=false)=>{
        const button=node('button',name,danger?'cm-remove':'secondary');
        button.type='button';
        button.onclick=fn;
        actions.append(button);
      };
    }

    function medicineRow(data) {
      const {item,code,title,unit,group,inRun}=data;
      const recorded=inRun && counted(run,item);
      const notes=[code,unit,item.lot && 'Lô '+item.lot,inRun && item.shelf,recorded && 'Đã kiểm',!inRun && 'Ngoài đợt'];
      const button=row(title,notes.filter(Boolean).join(' · '),group);
      if (readOnly) return;
      if (code && !globalThis.pharmaGroups.isVaccine(item)) button('Đổi nhóm',()=>edit('assign',data));
      if (!inRun) button('Thêm vào đợt',()=>edit('addDrug',data));
      else if (!recorded) button('Xóa',()=>{
        if (confirm('Xóa dòng “'+title+'” ('+code+') khỏi đợt này? Báo cáo tồn kho gốc và phân nhóm theo mã vẫn được giữ.'))
          void commit({type:'deleteDrug',id:item.id},'Đã xóa dòng thuốc khỏi đợt.');
      },true);
    }

    function groupRows() {
      const counts=new Map();
      for (const {group} of medicines) counts.set(group,(counts.get(group)??0)+1);
      for (const name of model.labels) {
        if (readOnly && !counts.has(name)) continue;
        const count=counts.get(name)??0;
        const button=row(name,count+' dòng trong đợt'+(name==='Khác'?' · Nhóm mặc định':''));
        if (count) button('Xem thuốc',()=>{
          scope.value='run';filter.value=name;search.value='';switchTab('medicines');
        });
        if (readOnly || name==='Khác' || name===globalThis.pharmaGroups.vaccine || name===globalThis.pharmaGroups.oncology) continue;
        button('Đổi tên',()=>edit('rename',{group:name}));
        button('Xóa',()=>{
          if (confirm('Xóa nhóm “'+name+'”? '+count+' dòng trong đợt và các mã thuộc nhóm này sẽ chuyển sang Khác. Số đếm vẫn được giữ.'))
            void commit({type:'remove',from:name},'Đã xóa nhóm và chuyển thuốc sang Khác.');
        },true);
      }
    }

    function render() {
      list.replaceChildren();
      const groups=tab==='groups';
      $('catMedicines').setAttribute('aria-pressed',String(!groups));
      $('catGroups').setAttribute('aria-pressed',String(groups));
      $('catFilters').hidden=groups;
      $('catAddGroup').hidden=readOnly||!groups;
      $('catAddDrug').hidden=readOnly||groups;
      if (groups) {
        groupRows();
        $('catTotal').textContent=list.childElementCount+' nhóm';
        $('catPrev').hidden=$('catNext').hidden=true;
      } else {
        const q=searchKey(search.value);
        const input=scope.value==='run'||readOnly ? medicines : allCodes();
        const rows=input.filter(r=>(scope.value!=='edited'||assigned.has(r.code)) &&
          (!filter.value||r.group===filter.value) && r.search.includes(q));
        page=Math.min(page,Math.max(0,Math.ceil(rows.length/size)-1));
        const start=page*size;
        for (const data of rows.slice(start,start+size)) medicineRow(data);
        $('catTotal').textContent=rows.length>size
          ? (start+1)+'–'+Math.min(start+size,rows.length)+' / '+rows.length+' dòng'
          : rows.length+' dòng thuốc';
        $('catPrev').hidden=$('catNext').hidden=rows.length<=size;
        $('catPrev').disabled=page===0;
        $('catNext').disabled=start+size>=rows.length;
      }
      if (!list.childElementCount) list.append(node('p',groups?'Đợt này chưa có nhóm thuốc.':'Không có thuốc phù hợp. Thử đổi bộ lọc hoặc tìm theo mã dược.','cm-empty'));
      list.scrollTop=0;
    }

    function switchTab(value) {
      tab=value;page=0;status();render();
    }
    function edit(type,data={}) {
      const adding=type==='addDrug', drug=adding||type==='assign';
      editing={type,code:data.code,from:data.group};
      status();
      $('catBrowse').hidden=true;form.hidden=false;
      $('catFormTitle').textContent={add:'Thêm nhóm',rename:'Đổi tên nhóm',assign:'Đổi nhóm thuốc',addDrug:'Thêm thuốc vào đợt'}[type];
      const count=medicines.filter(x=>x.code===data.code).length;
      $('catContext').textContent=type==='assign'
        ? data.title+' · '+data.code+'. '+(count?'Áp dụng cho '+count+' dòng cùng mã trong đợt và các lần nhập sau.':'Lưu phân nhóm cho lần nhập sau.')
        : type==='rename'?'Tên mới áp dụng cho các thuốc trong nhóm và các lần nhập sau.':'';
      $('catInputs').disabled=$('catInputs').hidden=!adding;
      $('catSelectLabel').hidden=$('catGroup').disabled=!drug;
      $('catNameLabel').hidden=$('catGroupName').disabled=drug;
      $('catGroupName').value=type==='rename'?data.group:'';
      $('catGroup').replaceChildren(...model.labels.map(v=>new Option(v,v)));
      $('catGroup').value=data.group||filter.value||'Khác';
      if (adding && globalThis.pharmaGroups.isVaccine(data.item)) $('catGroup').disabled=true;
      $('catCode').value=data.code??'';
      $('catCode').readOnly=!!data.code;
      $('catStock').value='';
      fillDetails(data.item);
      $('catReset').hidden=type!=='assign'||!assigned.has(data.code);
      $(drug?adding?(data.code?'catStock':'catCode'):'catGroup':'catGroupName').focus();
    }

    function fillDetails(item) {
      for (const [id,prop] of [['catName','name'],['catUnit','unit'],['catStrength','strength']]) {
        $(id).value=item?.[prop]??'';
        $(id).readOnly=!!item?.name;
      }
    }
    $('catCode').onchange=()=>{
      const code=key($('catCode').value);
      const known=globalThis.pharmaCatalog?.find({code});
      if (known || $('catName').readOnly) fillDetails(known);
      $('catGroup').disabled=globalThis.pharmaGroups.isVaccine({code});
      $('catGroup').value=known || assigned.has(code) || $('catGroup').disabled ? model.info(code) : filter.value||model.info(code);
    };

    function finishEdit() {
      editing=null;form.hidden=true;$('catBrowse').hidden=false;status();
    }
    async function commit(change,message) {
      if (busy) return;
      busy=true;
      $('catBrowse').inert=form.inert=true;
      $('catClose').disabled=true;
      try {
        if (current()!==run||run.items!==snapshot||rules!==plan()) throw Error('Danh mục đã thay đổi. Hãy đóng rồi mở lại.');
        await save(run,change);
        if (!dialog.open || current()!==run) return;
        finishEdit();
        refresh();
        if (change.type==='addDrug') {scope.value='run';filter.value='';search.value=change.code;page=0;}
        render();
        status(message);
      } catch(error) {status(error.message,true)}
      finally {
        busy=false;
        $('catBrowse').inert=form.inert=false;
        $('catClose').disabled=false;
      }
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const {type,from,code}=editing;
      const change=type==='addDrug'
        ? {type,code:$('catCode').value,drugName:$('catName').value,unit:$('catUnit').value,
            strength:$('catStrength').value,stock:$('catStock').value,name:$('catGroup').value}
        : type==='assign'?{type,code,name:$('catGroup').value}:{type,from,name:$('catGroupName').value};
      void commit(change,{add:'Đã thêm nhóm.',rename:'Đã đổi tên nhóm.',assign:'Đã lưu phân nhóm.',addDrug:'Đã thêm thuốc vào đợt.'}[type]);
    };
    $('catReset').onclick=()=>{
      if (confirm('Đưa tất cả các dòng mã '+editing.code+' về nhóm mặc định theo mã dược?'))
        void commit({type:'reset',code:editing.code},'Đã khôi phục phân nhóm theo mã.');
    };
    $('catAddDrug').onclick=()=>edit('addDrug');
    $('catAddGroup').onclick=()=>edit('add');
    $('catCancel').onclick=()=>{finishEdit();refresh();render()};
    dialog.addEventListener('groupsync',()=>{
      if (!busy && !editing && dialog.open && current()===run && (rules!==plan() || run.items!==snapshot)) {
        refresh();render();
      }
    });
    $('catMedicines').onclick=()=>switchTab('medicines');
    $('catGroups').onclick=()=>switchTab('groups');
    $('catClose').onclick=()=>dialog.close();
    dialog.oncancel=e=>{
      if (busy || editing) e.preventDefault();
      if (editing && !busy) finishEdit();
    };
    dialog.onclose=()=>{
      if (dialog.open) return;
      list.replaceChildren();form.reset();filter.replaceChildren();$('catGroup').replaceChildren();
      $('catContext').textContent=search.value='';editing=null;
      available=medicines=snapshot=run=model=assigned=null;
    };
    $('catPrev').onclick=()=>{page--;render()};
    $('catNext').onclick=()=>{page++;render()};
    search.oninput=filter.onchange=scope.onchange=()=>switchTab('medicines');
    return ()=>{
      run=current();
      if (run.source!=='local' && run.source!=='cloud') return;
      try {
        refresh();finishEdit();
        scope.value=run.items.length||readOnly?'run':'all';search.value='';filter.value='';
        switchTab('medicines');
        dialog.showModal();
      } catch(error) {alert(error.message)}
    };
  }
  return {apply,mount};
})();
if (typeof module !== 'undefined') module.exports = globalThis.inventoryCatalogManager;
