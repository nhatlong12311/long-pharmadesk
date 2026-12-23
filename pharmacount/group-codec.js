'use strict';

// The first character fixes the built-in label indexes (1 = five families,
// 2 = eleven subgroups). ":" is JSON, "z" is gzip JSON encoded as base64.
globalThis.inventoryGroupCodec = (() => {
  const limit = 2600, maxJSON = 256 * 1024;
  const defaults = version => version === '1'
    ? [...globalThis.pharmaGroups.legacy] : globalThis.pharmaGroups.labels.slice(0,-1);
  const tooLarge = () => Object.assign(
    Error('Phân nhóm vượt dung lượng đồng bộ của tài khoản. Cần bật bảng lưu phân nhóm trên máy chủ.'),
    {code:'GROUP_PLAN_TOO_LARGE'});
  const invalid = () => Error('Dữ liệu phân nhóm của tài khoản không hợp lệ.');

  function pack(plan, version) {
    globalThis.inventoryGroupPlan.validate(plan);
    if (plan == null) return null;
    const original = defaults(version);
    // A zero keeps the original slot, null retires it. Omit trailing defaults.
    const changes = plan.builtin.map((name, i) => name === original[i] ? 0 : name);
    while (changes.at(-1) === 0) changes.pop();
    const labels = ['Khác', ...plan.builtin, ...plan.custom];
    const indexes = new Map(labels.map((name, i) => [name, i]));
    // Preserve code spelling and order independently of catalog revisions.
    return [changes, plan.custom, plan.assignments.flatMap(([code, name]) => [code, indexes.get(name)])];
  }

  function unpack(data, version) {
    if (data === null) return null;
    if (!Array.isArray(data) || data.length !== 3 || !data.every(Array.isArray)) throw invalid();
    const [changes, custom, pairs] = data;
    const builtin = defaults(version);
    if (changes.length > builtin.length || pairs.length % 2) throw invalid();
    changes.forEach((name, i) => { if (name !== 0) builtin[i] = name; });
    const labels = ['Khác', ...builtin, ...custom], assignments = [];
    for (let i = 0; i < pairs.length; i += 2) {
      const index = pairs[i + 1];
      if (!Number.isSafeInteger(index) || index < 0 || index >= labels.length || labels[index] === null)
        throw invalid();
      assignments.push([pairs[i], labels[index]]);
    }
    return {builtin, custom, assignments};
  }

  async function encode(plan) {
    const version = plan?.builtin?.length === globalThis.pharmaGroups.legacy.length ? '1' : '2';
    const json = JSON.stringify(pack(plan, version));
    const bytes = new TextEncoder().encode(json);
    if (bytes.length > maxJSON) throw tooLarge();
    if (bytes.length >= 96 && typeof CompressionStream === 'function' && typeof DecompressionStream === 'function') {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const zipped = new Uint8Array(await new Response(stream).arrayBuffer());
      const length = 4 * Math.ceil(zipped.length / 3);
      if (length < bytes.length && length + 2 <= limit) return version + 'z' + btoa(String.fromCharCode(...zipped));
    }
    if (bytes.length + 2 > limit) throw tooLarge();
    return version + ':' + json;
  }

  async function inflate(payload) {
    const binary = atob(payload);
    if (btoa(binary) !== payload) throw invalid();
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder('utf-8', {fatal:true});
    let total = 0, json = '';
    while (true) {
      const {done, value} = await reader.read();
      if (done) return json + decoder.decode();
      total += value.length;
      if (total > maxJSON) {
        await reader.cancel();
        throw invalid();
      }
      json += decoder.decode(value, {stream:true});
    }
  }

  async function decode(text) {
    if (typeof text !== 'string' || text.length > limit || new TextEncoder().encode(text).length > limit ||
        !/^[12][:z]/.test(text)) throw invalid();
    const zipped = text[1] === 'z';
    if (zipped && typeof DecompressionStream !== 'function')
      throw Error('Cần cập nhật trình duyệt để đọc dữ liệu phân nhóm đã nén.');
    try {
      const payload = text.slice(2);
      const json = zipped ? await inflate(payload) : payload;
      return globalThis.inventoryGroupPlan.validate(unpack(JSON.parse(json), text[0]));
    } catch {
      throw invalid();
    }
  }

  return {encode, decode};
})();

if (typeof module !== 'undefined') module.exports = globalThis.inventoryGroupCodec;
