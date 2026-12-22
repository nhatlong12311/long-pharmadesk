// Only the ward session token is kept in this tab. The public key grants no table access.
(() => {
  const endpoint = 'https://vclaewofygbnpzmgbznm.supabase.co/rest/v1/rpc/tt_daily_ledger';
  const apiKey = 'sb_publishable_kCvLH5a10bnvyyHr7sE6AQ_eKWFZekZ';
  const sessionKey = 'kiem-ke-tt.ward-session.v1';
  const gate = new URL('./enter.html', location.href);
  const home = new URL('./', location.href);
  const selected = new URLSearchParams(location.search).get('day');
  if (/^\d{4}-\d{2}-\d{2}$/.test(selected || '')) {
    gate.searchParams.set('day', selected);
    home.searchParams.set('day', selected);
  }
  if (location.hash === '#doi-chieu') { home.hash = gate.hash = location.hash; }
  async function rpc(action, payload) {
    const target = action.startsWith('print') ? 'tt_warehouse_print' : action.startsWith('note') ? 'tt_stock_note' :
      action.startsWith('stock') ? 'tt_stock_sync' : 'tt_daily_ledger';
    const url = endpoint.replace('tt_daily_ledger', target);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), action === 'stockDay' || action === 'printStatus' ? 15000 : 45000);
    let response, data;
    try {
      response = await fetch(url, {
        method: 'POST', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: controller.signal,
        headers: {apikey: apiKey, 'Content-Type': 'application/json'},
        body: JSON.stringify({action, session_token: sessionStorage.getItem(sessionKey) || '', payload})
      });
      data = await response.json();
    } catch {
      const error=Error('Chưa nhận được phản hồi từ sổ khoa. Kiểm tra kết nối mạng.');
      error.uncertain=true;
      throw error;
    } finally {
      clearTimeout(timeout);
    }
    if (data.unauthorized) {
      sessionStorage.removeItem(sessionKey);
      location.replace(gate);
      throw Error(data.error || 'Vui lòng nhập lại mã khoa.');
    }
    if (!response.ok || data.error) {
      const error=Error(data.error || data.message || 'Chưa kết nối được sổ khoa.');
      error.uncertain=response.status>=500 || response.status===408;
      throw error;
    }
    return data;
  }
  // The deferred stock page can start its first read before the UI bundle is ready.
  // Reuse it once, only for the same day and the same active session.
  let opening;
  if (document.currentScript?.hasAttribute('data-stock-start') && sessionStorage.getItem(sessionKey)) {
    const picker = document.getElementById('day');
    if (picker) {
      picker.value = gate.searchParams.get('day') || '';
      const day = picker.value || new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Ho_Chi_Minh'}).format(new Date());
      const promise = rpc('stockDay', {day, includeNotes: true});
      promise.catch(() => {}); // load() will handle errors and offer a retry.
      opening = {day, promise, session: sessionStorage.getItem(sessionKey), started: Date.now()};
    }
  }
  async function request(path, payload = {}) {
    const [, , action, date] = path.split('/');
    if (opening && action === 'stockDay') {
      const first = opening;
      opening = null;
      if (payload.day === first.day && payload.includeNotes && payload.knownVersion == null &&
          sessionStorage.getItem(sessionKey) === first.session && Date.now() - first.started < 15000) {
        return first.promise;
      }
    }
    if (action === 'day') {
      const data = await rpc(action, {day: date});
      for (const row of data.rows) {
        row.reference = row.ref && {...row.ref, returns: row.ref.returns ?? 0};
        row.data = {...row.draft, method: row.scope === 'shelf' ? 'shelfIssue' : 'direct',
          basis: 'direct', dutyIssued: row.draft?.dutyIssued ?? 0,
          machine: row.ref?.qty ?? row.draft?.machine ?? null};
      }
      return data;
    }
    if (action === 'history') return rpc(action, {month: date});
    const result = await rpc(action, payload);
    if (action === 'exit') sessionStorage.removeItem(sessionKey);
    return result;
  }
  globalThis.ttDaily = {request, gate, home, hasSession: () => Boolean(sessionStorage.getItem(sessionKey))};
  if (location.pathname.endsWith('/enter.html')) {
    document.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      const message = document.getElementById('msg');
      button.disabled = true;
      message.textContent = 'Đang mở sổ…';
      try {
        const {token} = await rpc('enter', {code: document.getElementById('code').value});
        sessionStorage.setItem(sessionKey, token);
        location.replace(home);
      } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
      }
    };
  } else if (!sessionStorage.getItem(sessionKey)) {
    location.replace(gate);
  }
})();
