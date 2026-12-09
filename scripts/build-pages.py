"""Assemble the ward ledger for the PharmaDesk Pages subdirectory."""
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)

def read(name):
    return (root / name).read_text(encoding="utf-8")

shutil.copyfile(root / "pages/tt-theme.css", out / "tt-theme.css")
(out / "ledger.html").write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Kiểm kê hằng ngày</title><script>location.replace("./"+location.search+location.hash)</script><a href="./">Kiểm kê hằng ngày</a></html>', encoding="utf-8")
shutil.copyfile(root / "pages/stock.html", out / "index.html")
shutil.copyfile(root / "pages/stock.js", out / "stock.js")
gate = read("src/gate.html").replace('Sổ kiểm thuốc</div>', 'Sổ TT</div>').split("<script>", 1)[0] + '<script src="./client.js"></script></body></html>'
gate = gate.replace("<body>", '<body class="tt-gate">').replace("</head>", '<link rel="stylesheet" href="./tt-theme.css"></head>')
(out / "enter.html").write_text(gate, encoding="utf-8")
shutil.copyfile(root / "pages/client.js", out / "client.js")
