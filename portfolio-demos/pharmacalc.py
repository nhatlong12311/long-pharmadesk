"""Publish the reviewed public web distribution. Never copy a private activation."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from time import sleep
from urllib.error import URLError
from urllib.request import urlopen

REVISION = "1cc34b9577cc6dfb7005e7eb43bdbbc9e9f1375b"
SOURCE = f"https://raw.githubusercontent.com/nhatlong12311/PharmaCalc/{REVISION}/dist/"
FILES = {
    "index.html": "46032e66e7e6b42bb9f05b594b1033a819bbd9df2ec76b1634a8fed6d438f738",
    "handbook.pack": "1d6c3658c742b4097ec9a52b253c858f877ca620407c28e97f6642d824cdc71d",
    "icon-180.png": "d37e10f26f4e721528b6bfe9d741ce06a84a4920f918f4a8a74f8b39ba8fa9d7",
    "icon-192.png": "947b22bd0a0c60bc56f832d979fa10372c57f9493befff518af6e4db29d7023f",
    "icon-512.png": "757d47ad9524611bf15e9b6df3e451b18ed7d9cc9ef691272420e854f6cd3e63",
    "manifest.webmanifest": "52e9eef15620af67b23924da687dcecd87d7a7030640e3ba89e0a61eae4050a6",
    "sw.js": "be0bb4665c70214b82eb54aefb638ec2a1d44d9c6da64ea93285d87f9d49fda0",
    "NOTICE.txt": "70e9255c2ef2247d5f7eb62ac9136cc56edb137f3923b34f0b6451a5387402aa",
}

# Only change the name shown in the portfolio and add a return link.
# Keep references to PharmaDesk in the clinical model and original import formats.
BANNER = """<div class="pc-intro" style="background:#e4f5f1;color:#145b54">
<div class="shell" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 0;font-size:12px">
<a href="/portfolio#pharmacalc" style="color:inherit;font-weight:600">← Portfolio</a>
<span>Miễn phí · Chưa thẩm định lâm sàng</span></div></div>"""


def download(name):
    for attempt in range(3):
        try:
            with urlopen(SOURCE + name, timeout=45) as response:
                return response.read()
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            sleep(1 + attempt)


def build(target, source=None):
    target.mkdir(parents=True, exist_ok=True)

    def install(name):
        content = (source / name).read_bytes() if source else download(name)
        if sha256(content).hexdigest() != FILES[name]:
            raise ValueError(f"Checksum mismatch for PharmaCalc {name}")
        if name == "index.html":
            page = content.decode()
            for old, new in [
                ('<head>', '''<head><script>
if(location.pathname.endsWith("/pharmacalc"))history.replaceState(null,"",location.pathname+"/"+location.search+location.hash);
</script>'''),
                ("<body>", "<body>" + BANNER),
                ("<title>PharmaDesk ·", "<title>PharmaCalc ·"),
                ('"aria-label":"PharmaDesk"', '"aria-label":"PharmaCalc"'),
                ('children:"Desk"', 'children:"Calc"'),
                ('children:["PharmaDesk ",', 'children:["PharmaCalc ",'),
            ]:
                if page.count(old) != 1:
                    raise ValueError("Check PharmaCalc integration for " + old)
                page = page.replace(old, new)
            content = page.encode()
        elif name == "manifest.webmanifest":
            manifest = json.loads(content)
            manifest.update(name="PharmaCalc – Công cụ dược lâm sàng", short_name="PharmaCalc")
            content = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
        (target / name).write_bytes(content)

    with ThreadPoolExecutor(max_workers=4) as workers:
        list(workers.map(install, FILES))


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
