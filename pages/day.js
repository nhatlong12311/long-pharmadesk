// Loaded only by the GitHub Pages build, in the same module as the shared UI.
function initDailyPages() {
  const dayFromLink = new URLSearchParams(location.search).get('day');
  if (validDay(dayFromLink)) dayInput.value = dayFromLink;
  $('#month').value = dayInput.value.slice(0, 7);
  const close = document.createElement('button');
  close.type = 'button';
  close.id = 'closeDay';
  close.className = 'primary';
  close.textContent = 'Chốt ngày';
  close.hidden = true;
  $('.panelactions').append(close);
  close.onclick = confirmCloseDay;
}
function updateCloseButton() {
  if (!pages) return;
  const closed = dayState.closed && !demo;
  $('#import').hidden = demo || closed || tab !== 'daily';
  $('#add').hidden = closed || tab === 'history';
  $('#closeDay').hidden = !ready || demo || closed || tab !== 'daily';
  if (closed && tab !== 'history') {
    $('#listTitle').textContent = 'Chênh lệch đã chốt';
    $('#subtitle').textContent = 'Đã chốt ngày ' + dateFmt(dayInput.value) + '. Sổ chỉ lưu chênh lệch từng thuốc.';
  }
}
function renderClosedDay() {
  const query = norm($('#query').value.trim());
  const scope = $('#scope').value, status = tab === 'daily' ? $('#status').value : '';
  const list = rows.filter(row => (!scope || row.scope === scope)
    && (!query || norm(row.name + ' ' + row.code).includes(query))
    && (!status || status === (row.delta === 0 ? 'ok' : 'diff')));
  const matched = rows.filter(row => row.delta === 0).length;
  $('#progressNum').textContent = rows.length + ' / ' + rows.length;
  $('#pct').textContent = '100%';
  $('#progressRing').style.setProperty('--p', '100%');
  $('#okCount').textContent = matched;
  $('#diffCount').textContent = rows.length - matched;
  $('#waitCount').textContent = 0;
  $('#listing').innerHTML = list.length ? '<div class="closed-results">' + list.map(row =>
    '<div><span><b>' + esc(row.name) + '</b><small>' + esc([row.code,label[row.scope],row.unit].filter(Boolean).join(' · ')) +
    '</small></span><strong>' + (row.delta === 0 ? 'Khớp · 0' : discrepancy({issue:row.scope === 'shelf',delta:row.delta},row.unit)) +
    '</strong></div>').join('') + '</div>' : empty('Không có thuốc phù hợp','Hãy kiểm tra bộ lọc.');
}
async function saveChangedFields(day, row, fields, values) {
  const patch = {};
  for (const field of fields) {
    const before = row.data[field] ?? null;
    const after = values[field] ?? null;
    if (before !== after || document.getElementById(field)?.dataset.edited) patch[field] = after;
  }
  if (Object.keys(patch).length) await request('/api/count', {day, drug: row.id, patch});
}
function confirmCloseDay() {
  if (!ready || demo || dayState.closed || tab !== 'daily') return;
  const day = dayInput.value, revision = dayState.revision;
  const touched = rows.filter(row => row.touched);
  const pending = touched.filter(row => row.delta == null);
  openDialog('Chốt ngày ' + dateFmt(day), touched.length + ' thuốc có số liệu',
    pending.length ? '<p>Cần hoàn tất đối chiếu cho ' + pending.length + ' thuốc trước khi chốt.</p><ul>' +
      pending.map(row => '<li>' + esc(row.name) + '</li>').join('') + '</ul>' :
      touched.length ? '<p>Sổ sẽ giữ chênh lệch cuối cùng của ' + touched.length + ' thuốc. Tồn đầu, tồn cuối, xuất trực và số liệu từ file sẽ được xóa khỏi sổ ngày. Sau khi chốt, ngày này chỉ còn để xem.</p>' :
      '<p>Chưa có số liệu để chốt.</p>', 'Chốt và lưu chênh lệch');
  $('#form button[type=submit]').disabled = !!pending.length || !touched.length;
  postForm(async () => {
    await request('/api/close', {day, revision});
    modal.close();
    await refresh();
    toast('Đã chốt và lưu chênh lệch ngày ' + dateFmt(day) + '.');
  });
}
