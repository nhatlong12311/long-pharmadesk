"""Assemble the ward ledger for the PharmaDesk Pages subdirectory."""
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)


def read(name):
    return (root / name).read_text(encoding="utf-8")


# Rebuild from the pinned public V1.6 sources, never from an installed PC or
# a transfer package. Only these three unpaired text files can be distributed.
station = Path("print-station/Tram_in_ngam_Windows_V1_8.zip")
base = root / "pages/print-station/Tram_in_ngam_Windows_V1_6.zip"
if sha256(base.read_bytes()).hexdigest() != "e352b5e7652f2220e612105efc0c3e819f842667e9640da4e9ada86b6760e39e":
    raise ValueError("Gói trạm in không khớp bản V1.6 công khai")
station_sources = {
    "HUONG_DAN.txt": "5f2cbc55f6a592720b5e05dc89b8fcce8d981915513e7f28b4f0dd2972ecd783",
    "Mo_tram_in_ngam.cmd": "a2f21c27303b77da3d2011abf9c10fa10e297643b6c257daa04aba2002f36ee5",
    "TramInNgam.cs": "1f2c217fd484cf9dc45ad816f5d5495b36281482e338bd63907c645089d71d81",
}
(out / station.parent).mkdir(exist_ok=True)
with TemporaryDirectory() as folder, ZipFile(base) as archive:
    for filename in station_sources:
        (Path(folder) / filename).write_bytes(archive.read(filename).replace(b"\r\n", b"\n"))
    subprocess.run(["git", "apply", str(root / "scripts/tt-station-print.patch")],
                   cwd=folder, check=True)
    with ZipFile(out / station, "w") as package:
        for filename, expected in station_sources.items():
            data = (Path(folder) / filename).read_bytes().replace(b"\n", b"\r\n")
            if sha256(data).hexdigest() != expected:
                raise ValueError("Tệp trạm in V1.8 không khớp bản đã kiểm tra: " + filename)
            package.writestr(ZipInfo(filename, (2026, 1, 1, 0, 0, 0)), data,
                             compress_type=ZIP_DEFLATED, compresslevel=9)

download = f"""<a class="tt-station-download" href="./{station.as_posix()}" download>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
  </svg>Tải trạm in Windows V1.8</a>"""
index = read("pages/stock.html").replace("<!--station-download-->", download)
gate = read("src/gate.html").replace("Sổ kiểm thuốc</div>", "Sổ TT</div>").split("<script>", 1)[0]
gate = gate.replace("</main>", download + "</main>")
gate += '<script src="./client.js"></script></body></html>'
gate = gate.replace("<body>", '<body class="tt-gate">').replace(
    "</head>", '<link rel="preconnect" href="https://vclaewofygbnpzmgbznm.supabase.co" crossorigin>'
    '<link rel="stylesheet" href="./tt-theme.css"></head>'
)
assets = (
    "huong-dan.html", "huong-dan.pdf", *(f"guide/hd{i}.png" for i in range(1, 7)),
    "tt-theme.css", "tt-mint.css", "tt-dialog.css", "client.js", "stock.js", "stock-files.js",
    "art/mark.svg", "art/desk-mark.svg", "art/kit.svg", "art/clip.svg", "art/scale.svg",
    "type/latin.woff2", "type/latin-ext.woff2", "type/vietnamese.woff2", "type/LICENSE.txt",
)
for name in assets:
    (out / name).parent.mkdir(exist_ok=True)
    source = root / "pages" / name
    shutil.copyfile(source, out / name)
    if name.startswith("type/"):
        continue  # Preload URLs must match the font-face sources.
    version = sha256(source.read_bytes()).hexdigest()[:12]
    index = index.replace(name + '"', f'{name}?v={version}"')
    gate = gate.replace(name + '"', f'{name}?v={version}"')

(out / "index.html").write_text(index, encoding="utf-8")
(out / "enter.html").write_text(gate, encoding="utf-8")
(out / "ledger.html").write_text('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Kiểm kê hằng ngày</title><script>location.replace("./"+location.search+location.hash)</script><a href="./">Kiểm kê hằng ngày</a></html>', encoding="utf-8")
