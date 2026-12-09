"""Assemble the ward ledger for the PharmaDesk Pages subdirectory."""
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

def read(name):
    return (root / name).read_text(encoding="utf-8")

html = read("src/index.html").replace("<title>Sổ kiểm thuốc</title>", "<title>Sổ TT · Kiểm kê hằng ngày</title>")
html = html.replace('</i></span>Sổ kiểm thuốc', '</i></span>Sổ TT')
html = html.replace('Kết quả được so với cột Xuất của cùng thuốc trong file ngày đó.',
                    'Sổ so kết quả với cột Xuất cùng ngày. Nhập trả và xuất trực mặc định bằng 0. '
                    'Mỗi lần lưu sẽ thay số cũ ở ô vừa sửa. Khi chốt ngày, sổ chỉ giữ chênh lệch từng thuốc.')
html = html.replace("<style>/*STYLE*/</style>", '<link rel="stylesheet" href="./style.css">')
html = html.replace('<script type="module">/*SCRIPT*/</script>', '<script src="./client.js"></script><script type="module" src="./app.js"></script>')
html = html.replace("<body>", '<body class="tt-ledger">').replace("</head>", '<link rel="stylesheet" href="./tt-theme.css"></head>')
shutil.copyfile(root / "pages/tt-theme.css", out / "tt-theme.css")
html = html.replace('<link rel="stylesheet" href="./style.css">', '<link rel="stylesheet" href="../pharmacount/theme.css"><link rel="stylesheet" href="./style.css">')
html = html.replace('<header class="mast">', '<div class="app-frame workspace-layout"><header class="mast">')
html = html.replace('<nav aria-label=', '<a href="./">Tồn kho</a><nav aria-label=')
html = html.replace('</main>', '</main></div>')
(out / "ledger.html").write_text(html, encoding="utf-8")
shutil.copyfile(root / "pages/stock.html", out / "index.html")
shutil.copyfile(root / "pages/stock.js", out / "stock.js")
gate = read("src/gate.html").replace('Sổ kiểm thuốc</div>', 'Sổ TT</div>').split("<script>", 1)[0] + '<script src="./client.js"></script></body></html>'
gate = gate.replace("<body>", '<body class="tt-gate">').replace("</head>", '<link rel="stylesheet" href="./tt-theme.css"></head>')
(out / "enter.html").write_text(gate, encoding="utf-8")
# report.js attaches import controls after the UI has been initialized.
app = "\n".join(read(name) for name in ("src/logic.js", "pages/day.js", "src/app.js", "src/report.js"))
(out / "app.js").write_text(app, encoding="utf-8")
css = read("src/style.css") + """
.closed-results>div{padding:12px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--line)}
.closed-results small{display:block;color:var(--quiet)}
.panelactions{flex-wrap:wrap}
"""
(out / "style.css").write_text(css, encoding="utf-8")
shutil.copyfile(root / "pages/client.js", out / "client.js")
