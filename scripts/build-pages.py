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
# a transfer package. The manual ZIP only contains these three unpaired files.
station = Path("print-station/Tram_in_ngam_Windows_V1_10.zip")
base = root / "pages/print-station/Tram_in_ngam_Windows_V1_6.zip"
if sha256(base.read_bytes()).hexdigest() != "e352b5e7652f2220e612105efc0c3e819f842667e9640da4e9ada86b6760e39e":
    raise ValueError("Gói trạm in không khớp bản V1.6 công khai")
station_sources = {
    "HUONG_DAN.txt": "32c11f682572b41d1d5a10c0bfd4b0b8cc23c955b4a1e73f9ae03fcda0619d5e",
    "Mo_tram_in_ngam.cmd": "06eb524470453a73b4428d8bbd4cf0c952be5d8ef62eb45f5a5df61f94db277d",
    "TramInNgam.cs": "76f53b5f59a4b498fedf018777230edd0069332c553834f4b9193f709286f16f",
}
(out / station.parent).mkdir(exist_ok=True)
with TemporaryDirectory() as folder, ZipFile(base) as archive:
    for filename in station_sources:
        (Path(folder) / filename).write_bytes(archive.read(filename).replace(b"\r\n", b"\n"))
    subprocess.run(["git", "apply", str(root / "scripts/tt-station-print.patch")],
                   cwd=folder, check=True)
    with ZipFile(out / station, "w") as package:
        for filename, expected in station_sources.items():
            data = (Path(folder) / filename).read_bytes()
            if filename == "TramInNgam.cs":
                for part in ("Updates.cs", "UpdateMenu.cs", "InventoryRouting.cs"):
                    data += read("scripts/station/" + part).encode("utf-8")
            data = data.replace(b"\n", b"\r\n")
            if sha256(data).hexdigest() != expected:
                raise ValueError("Tệp trạm in V1.10 không khớp bản đã kiểm tra: " + filename)
            package.writestr(ZipInfo(filename, (2026, 1, 1, 0, 0, 0)), data,
                             compress_type=ZIP_DEFLATED, compresslevel=9)

if sys.argv[2:] == ["--station-only"]:
    sys.exit(0)

# Publish only the verified public release. Signing is never part of a Pages build.
from station.release import publish
publish(out / station, out / station.parent)

download = f"""<a class="tt-station-download" href="./{station.as_posix()}" download>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>
  </svg>Tải trạm in Windows V1.10</a>"""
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
