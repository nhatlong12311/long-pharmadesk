'use strict';

// Builtin slots follow groups.js. A null slot stays retired on
// later imports. Keep code assignments as pairs so every drug code is data.
globalThis.inventoryGroupPlan = (() => {
  const other = 'Khác';
  const clean = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  const key = name => clean(name).toLowerCase();
  const codeKey = code => String(code ?? '').trim().toUpperCase();
  const missing = name => !name || /^#(N\/A|REF!|VALUE!)$/i.test(name);
  const defaults = () => ({
    builtin: globalThis.pharmaGroups.labels.filter(name => name !== other),
    custom: [], assignments: []
  });
  const canonical = name => globalThis.pharmaGroups.forItem({inventoryGroup:name});

  // Interpret five-slot plans without rewriting a saved backup or a pending
  // sync revision. An unchanged family splits. A rename or deletion applies
  // to every child slot. Explicit assignments to an old family keep its name.
  function expand(plan) {
    const legacy = globalThis.pharmaGroups.legacy;
    if (plan.builtin.length !== legacy.length) return plan;
    const builtin = defaults().builtin;
    plan.builtin.forEach((name, i) => {
      if (name === legacy[i]) return;
      const start = i < 3 ? i*3 : i+6;
      builtin.fill(name === null ? null : canonical(name), start, start+(i < 3 ? 3 : 1));
    });
    const assignments = plan.assignments.map(([code,name]) => [code,canonical(name)]);
    const custom = new Set(plan.custom.map(canonical));
    for (const [,name] of assignments) custom.add(name);
    for (const name of [...builtin,other]) custom.delete(name);
    return {builtin,custom:[...custom],assignments};
  }

  function validate(plan) {
    if (plan == null) return plan;
    const invalid = () => { throw Error('Thiết lập phân nhóm không hợp lệ.'); };
    const {builtin, custom, assignments} = plan;
    if (typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).length !== 3 ||
        !['builtin', 'custom', 'assignments'].every(field => Object.hasOwn(plan, field)) ||
        !Array.isArray(builtin) || ![globalThis.pharmaGroups.legacy.length,defaults().builtin.length].includes(builtin.length) ||
        !Array.isArray(custom) || !Array.isArray(assignments)) invalid();
    const legacy = builtin.length === globalThis.pharmaGroups.legacy.length;
    const names = new Set([other]), keys = new Set([key(other)]);
    for (const [index, name] of [...builtin, ...custom].entries()) {
      if (index < builtin.length && name === null) continue;
      // Expanded renamed families share a label across multiple slots.
      const shared = !legacy && index < builtin.length && name !== other && names.has(name);
      if (typeof name !== 'string' || name !== clean(name) || missing(name) ||
          (keys.has(key(name)) && !shared) ||
          (canonical(name) !== name && !(legacy && key(canonical(name)) === key(name)))) invalid();
      names.add(name);
      keys.add(key(name));
    }
    const codes = new Set();
    for (const pair of assignments) {
      if (!Array.isArray(pair) || pair.length !== 2) invalid();
      const [code, name] = pair;
      if (typeof code !== 'string' || !code || code !== codeKey(code) || codes.has(code) || !names.has(name)) invalid();
      codes.add(code);
    }
    return plan;
  }

  function create(plan, items = []) {
    const source = expand(validate(plan) ?? defaults());
    const groups = globalThis.pharmaGroups;
    const assignments = new Map(source.assignments);
    const available = new Map();
    const dedicated = item => groups.isVaccine(item) ? groups.vaccine :
      groups.isOncology(item) ? groups.oncology : null;
    const automatic = code => dedicated({code}) ??
      source.builtin[groups.labels.indexOf(groups.name(code))] ?? other;
    const info = code => dedicated({code}) ??
      assignments.get(codeKey(code)) ?? automatic(code);
    function group(item) {
      if (dedicated(item)) return dedicated(item);
      // An explicit spreadsheet value (even Khác) takes precedence on import.
      const value = [item.inventoryGroup, item.raw?.['Phân nhóm']].map(clean).find(name => !missing(name));
      if (!value) return info(item.code);
      const name = groups.forItem({inventoryGroup:value});
      return available.get(key(name)) ?? name;
    }
    // Vắc xin is a derived category, not a new slot in stored account plans.
    for (const name of [...source.builtin, ...source.custom, groups.vaccine, groups.oncology, other]) {
      if (name) available.set(key(name), name);
    }
    for (const item of items) {
      const name = group(item);
      available.set(key(name), name);
    }
    function existing(name) {
      const label = typeof name === 'string' && available.get(key(name));
      if (!label) throw Error('Không tìm thấy nhóm đã chọn.');
      return label;
    }
    function newName(value) {
      const name = clean(value);
      if (typeof value !== 'string' || missing(name)) throw Error('Vui lòng nhập tên nhóm hợp lệ.');
      if (available.has(key(name)) || groups.forItem({inventoryGroup:name}) !== name)
        throw Error('Tên nhóm đã có hoặc trùng với tên viết tắt của nhóm khác.');
      return name;
    }

    function edit(action) {
      const builtin = [...source.builtin], custom = new Set(source.custom), codes = new Map(assignments);
      const {type, name, from, code} = action;
      let matches, target;
      if (type === 'add') {
        custom.add(newName(name));
      } else if (type === 'rename' || type === 'remove') {
        const current = existing(from);
        if (current === other) throw Error('Không thể đổi tên hoặc xóa nhóm Khác.');
        if (current === groups.oncology) throw Error('Ung thư là nhóm riêng theo sổ kiểm.');
        if (current === groups.vaccine) throw Error('Vắc xin là nhóm riêng theo loại dược.');
        target = type === 'rename' ? newName(name) : other;
        if (builtin.includes(current)) {
          for (const [i,label] of builtin.entries()) {
            if (label === current) builtin[i] = target === other ? null : target;
          }
        } else {
          custom.delete(current);
          if (target !== other) custom.add(target);
        }
        for (const [drug, label] of codes) if (label === current) codes.set(drug, target);
        matches = item => group(item) === current;
      } else if (type === 'assign' || type === 'reset') {
        const drug = codeKey(code);
        if (typeof code !== 'string' || !drug) throw Error('Vui lòng nhập mã dược.');
        const fixed = dedicated(items.find(item=>codeKey(item.code)===drug)??{code});
        if (type === 'assign') {
          target = existing(name);
          if (fixed && target !== fixed) throw Error(fixed+' được kiểm theo nhóm riêng.');
          // A group known only from this inventory now needs to survive the next import.
          if (!fixed) {
            if (target !== other && !builtin.includes(target)) custom.add(target);
            codes.set(drug, target);
          }
        } else {
          codes.delete(drug);
          target = fixed || automatic(drug);
        }
        matches = item => codeKey(item.code) === drug;
      } else throw Error('Thao tác phân nhóm không hợp lệ.');
      const next = validate({builtin, custom:[...custom], assignments:[...codes]});
      const updated = items.map(item => matches?.(item)
        ? {...item, inventoryGroup:target, raw:{...item.raw, 'Phân nhóm':target}} : item);
      return {plan:next, items:updated};
    }
    return {labels:[...available.values()].sort(groups.order), group, info, edit};
  }
  return {create, validate};
})();

if (typeof module !== 'undefined') module.exports = globalThis.inventoryGroupPlan;
