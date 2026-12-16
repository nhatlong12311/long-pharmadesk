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


# Distribute only the reviewed, unpaired installer. A transfer ZIP contains a
# private station credential, so never copy a directory or discover ZIPs by glob.
station = Path("print-station/Tram_in_ngam_Windows_V1_6.zip")
installer = (root / "pages" / station).read_bytes()
if sha256(installer).hexdigest() != "e352b5e7652f2220e612105efc0c3e819f842667e9640da4e9ada86b6760e39e":
    raise ValueError("Gói trạm in không khớp bản V1.6 đã kiểm tra")
(out / station.parent).mkdir(exist_ok=True)
(out / station).write_bytes(installer)
download = f"""<a class="tt-station-download" href="./{station.as_posix()}" download>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
  </svg>Tải trạm in Windows V1.6</a>"""
index = read("pages/stock.html").replace("<!--station-download-->", download)
gate = read("src/gate.html").replace("Sổ kiểm thuốc</div>", "Sổ TT</div>").split("<script>", 1)[0]
gate = gate.replace("</main>", download + "</main>")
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
