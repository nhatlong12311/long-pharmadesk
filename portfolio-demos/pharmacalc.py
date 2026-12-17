"""Publish the reviewed public web distribution. Never copy a private activation."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from time import sleep
from urllib.error import URLError
from urllib.request import urlopen

REVISION = "763b4e146cec440167c8c433d96d20e5088b0cf9"
SOURCE = f"https://raw.githubusercontent.com/nhatlong12311/PharmaCalc/{REVISION}/dist/"
FILES = {
    "index.html": "3402fcbf0a1ea3c7bd57d9b68334a964b728f4d77b011911b8dc5db120ba51be",
    "icon-180.png": "d37e10f26f4e721528b6bfe9d741ce06a84a4920f918f4a8a74f8b39ba8fa9d7",
    "icon-192.png": "947b22bd0a0c60bc56f832d979fa10372c57f9493befff518af6e4db29d7023f",
    "icon-512.png": "757d47ad9524611bf15e9b6df3e451b18ed7d9cc9ef691272420e854f6cd3e63",
    "manifest.webmanifest": "8af7109c175d84ccf6d772d919499c1d08fe75ca8c168856d54088b97193d53b",
    "sw.js": "789902e69b73eda013e60445e879ebd126a474fa34c98a9bc1199ca401cd2b00",
    "NOTICE.txt": "70e9255c2ef2247d5f7eb62ac9136cc56edb137f3923b34f0b6451a5387402aa",
}

# Public release from the app's README. The normal dist uses the legacy pack.
# Only pin the public manifest here. Vercel routes the hashed assets to the
# official host on demand and the upstream reader verifies each SHA-256.
LEGACY_PACK = "1d6c3658c742b4097ec9a52b253c858f877ca620407c28e97f6642d824cdc71d"
PUBLIC_LIBRARY = {
    "catalog": {
        "sha256": "5c632dc8e5edf051791d3654966824868aca6cb9249d9d3e9c73631650f113d9",
        "size": 668383
    },
    "archive": {
        "sha256": "e831ebff8f07b37daeedbb54484efcde3ab4775a6a728e497185bf4f0896d445",
        "size": 13717472,
        "parts": 1
    },
    "extra": {
        "sha256": "43775ef628e1d38cb5f6e2908d5aed0c505bf71e3c55daaa799ee46baf12b669",
        "size": 56948608,
        "parts": 4
    },
    "standalone": True
}
CATALOG = PUBLIC_LIBRARY["catalog"]["sha256"]


# A portfolio link sets the initial language for this visit only. Direct visits
# use the app's preference. The app itself handles manual changes and storage.
HEAD = """<head><script>
if (location.pathname.endsWith("/pharmacalc")) {
  history.replaceState(history.state, "", location.pathname + "/" + location.search + location.hash);
}
function portfolioLanguage(key) {
  const lang = new URLSearchParams(location.search).get("lang");
  return lang === "en" || lang === "vi" ? lang : globalThis.localStorage?.getItem(key);
}
</script>"""

BANNER = """<div class="pc-intro" style="background:#e4f5f1;color:#145b54">
<div class="shell" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 0;font-size:12px">
<a href="/portfolio#pharmacalc" style="color:inherit;font-weight:600">← Portfolio</a>
<span>Miễn phí · Chưa thẩm định lâm sàng</span></div></div>
<script>
new MutationObserver(() => {
  const lang = document.documentElement.lang;
  const en = lang === "en";
  document.querySelector(".pc-intro a").href = en ? "/portfolio?lang=en#pharmacalc" : "/portfolio#pharmacalc";
  document.querySelector(".pc-intro span").textContent = en
    ? "Free · Not clinically validated" : "Miễn phí · Chưa thẩm định lâm sàng";
  const url = new URL(location.href);
  if (url.searchParams.has("lang") && url.searchParams.get("lang") !== lang) {
    url.searchParams.set("lang", lang);
    history.replaceState(history.state, "", url);
  }
}).observe(document.documentElement, {attributes:true, attributeFilter:["lang"]});
</script>"""


def integrate(page):
    legacy = (f'<script id="pharma-database" type="application/octet-stream" '
              f'data-format="gcm" data-sha256="{LEGACY_PACK}"></script>')
    library = (f'<script id="pharma-database" type="application/json" '
               f'data-format="open" data-sha256="{CATALOG}">'
               + json.dumps(PUBLIC_LIBRARY, separators=(",", ":")) + "</script>")
    # Change UI copy, including translation keys, but preserve the original
    # PharmaDesk model, file formats, device data and clinical calculations.
    for phrase, count in [
        ("PharmaDesk ·", 3),  # static title and both runtime titles
        ('"aria-label":"PharmaDesk"', 1),
        ('children:["PharmaDesk ",', 1),
        ("dùng PharmaDesk.", 1),
        ("ứng dụng PharmaDesk.", 2),
        ("the PharmaDesk tab or app.", 1),
        ("PharmaDesk không tự gửi", 4),
        ("PharmaDesk does not send", 2),
        ("khỏi PharmaDesk trên", 2),
        ("from PharmaDesk on", 1),
    ]:
        if page.count(phrase) != count:
            raise ValueError("Check PharmaCalc branding for " + phrase)
        page = page.replace(phrase, phrase.replace("PharmaDesk", "PharmaCalc"))
    for old, new in [
        (legacy, library),
        ('children:"Desk"', 'children:"Calc"'),
        ("globalThis.localStorage?.getItem(", "portfolioLanguage("),
        ("<head>", HEAD),
        ("<body>", "<body>" + BANNER),
    ]:
        if page.count(old) != 1:
            raise ValueError("Check PharmaCalc integration for " + old)
        page = page.replace(old, new)
    return page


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
            content = integrate(content.decode()).encode()
        elif name == "manifest.webmanifest":
            manifest = json.loads(content)
            manifest.update(name="PharmaCalc – Tra thuốc và công cụ dược lâm sàng", short_name="PharmaCalc")
            content = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
        (target / name).write_bytes(content)

    with ThreadPoolExecutor(max_workers=4) as workers:
        list(workers.map(install, FILES))

    # Match scripts/build-open.mjs --public. Key the offline shell by our
    # integrated HTML too, so branding and language updates invalidate it.
    worker = target / "sw.js"
    script = worker.read_text(encoding="utf-8")
    if script.count(LEGACY_PACK) != 1 or script.count("8b3d7f8242c6:") != 1:
        raise ValueError("Check PharmaCalc service worker")
    revision = sha256((target / "index.html").read_bytes() + worker.read_bytes()
                      + (target / "manifest.webmanifest").read_bytes()).hexdigest()[:12]
    script = script.replace(LEGACY_PACK, "catalog:" + CATALOG).replace("8b3d7f8242c6:", revision + ":")
    worker.write_text(script, encoding="utf-8")


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
