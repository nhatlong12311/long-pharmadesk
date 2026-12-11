"""Assemble the ward ledger for the PharmaDesk Pages subdirectory."""
from hashlib import sha256
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)


def read(name):
    return (root / name).read_text(encoding="utf-8")


index = read("pages/stock.html")
gate = read("src/gate.html").replace("Sổ kiểm thuốc</div>", "Sổ TT</div>").split("<script>", 1)[0]
gate += '<script src="./client.js"></script></body></html>'
gate = gate.replace("<body>", '<body class="tt-gate">').replace(
    "</head>", '<link rel="preconnect" href="https://vclaewofygbnpzmgbznm.supabase.co" crossorigin>'
    '<link rel="stylesheet" href="./tt-theme.css"></head>'
)
for name in ("tt-theme.css", "client.js", "stock.js", "stock-files.js"):
    source = root / "pages" / name
    shutil.copyfile(source, out / name)
    version = sha256(source.read_bytes()).hexdigest()[:12]
    index = index.replace(name + '"', f'{name}?v={version}"')
    gate = gate.replace(name + '"', f'{name}?v={version}"')

(out / "index.html").write_text(index, encoding="utf-8")
(out / "enter.html").write_text(gate, encoding="utf-8")
(out / "ledger.html").write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Kiểm kê hằng ngày</title><script>location.replace("./"+location.search+location.hash)</script><a href="./">Kiểm kê hằng ngày</a></html>', encoding="utf-8")
