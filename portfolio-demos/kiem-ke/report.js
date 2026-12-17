// Preview and export only the demo tab's current local counts.
function prepareStocktake() {
  const rows = compareNxt(state.nxtReport, state, state.counts);
  const done = rows.filter(row => row.actual !== null).length;
  $('demoProgress').textContent = 'Dữ liệu giả lập · Đã kiểm ' + done + '/' + rows.length + ' dòng';
  return [
    ['Mã', 'Kệ', 'Thuốc', 'Lô', 'ĐVT', 'Tồn cuối', 'Đã đếm', 'Lệch', 'Đối chiếu'],
    ...rows.map(({matches:[item], amount, actual, delta, reason}) => [
      item.code, item.shelf, item.name + ' ' + item.strength, item.lot, item.unit,
      amount, actual ?? '', delta ?? '', actual === null ? 'Chưa kiểm' : reason
    ])
  ];
}
function reportPreview() {
  const [headers, ...rows] = prepareStocktake();
  const cells = (line, tag) => line.map(value => '<' + tag + '>' + safe(value) + '</' + tag + '>').join('');
  $('demoTable').innerHTML = '<thead><tr>' + cells(headers, 'th') + '</tr></thead><tbody>' +
    rows.map(line => '<tr>' + cells(line, 'td') + '</tr>').join('') +
    '</tbody>';
}
function downloadCsv(file, rows) {
  function cell(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^\s*[-=+@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  const content = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF',content], {type:'text/csv;charset=utf-8'}));
  link.download = 'PharmaCount_demo_' + file + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
$('demoPreview').onclick = () => document.querySelector('[data-tab="export"]').click();
$('demoCatalog').onclick = () => document.querySelector('[data-tab="count"]').click();
$('demoDownload').onclick = () => downloadCsv('kiem_ke', prepareStocktake());
$('exportHistory').onclick = () => {
  const items = new Map(state.items.map(item => [item.id, item]));
  downloadCsv('lich_su', [
    ['Mã', 'Thuốc', 'Thời gian', 'Người kiểm', 'Tổng kiểm', 'Đơn vị', 'Ghi chú'],
    ...localCountHistory(state).map(entry => {
      const item = items.get(entry.item_id);
      return [item.code, item.name, entry.entered_at, entry.person, entry.actual, item.unit, entry.note];
    })
  ]);
};
$('demoPrint').onclick = () => window.print();
window.addEventListener('beforeprint', reportPreview);
