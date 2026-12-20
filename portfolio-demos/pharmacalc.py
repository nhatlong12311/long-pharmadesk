"""Publish the reviewed public web distribution. Never copy a private activation."""

import base64
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from time import sleep
from urllib.error import URLError
from urllib.request import urlopen
from zipfile import ZipFile

REVISION = "79dd19baa140aa27b14279805498d55d5219ee78"
REPO = "https://raw.githubusercontent.com/nhatlong12311/PharmaCalc/"
FILES = {
    "index.html": "a69ea34f301eeedb6318324ec9e6b40fe4c18372061b929fc3aa881b1ec089d7",
    "icon-180.png": "2623517fb7aea219a9cc6a52ab2f8f9e67a699dc17cffd3f02210e5ad2e8239d",
    "icon-192.png": "f2c958a7046cd01f0b0e0e997e58196fe943f78a698fde0f6eadaf884fe72278",
    "icon-512.png": "e52ef52fa7021e32a8ba4d2dfe6259a3eabe98066c5fe1a0c1ab6e8af60890cf",
    "manifest.webmanifest": "89ce059269b07169788d04bbd7047be8e300bb2eb8f3f96eb6b151f6032f5bed",
    "sw.js": "bd7cce34cd77dc14efd7129b7cd46484dde804bdc8a3f79fabd1dec35b6eff06",
    "NOTICE.txt": "70e9255c2ef2247d5f7eb62ac9136cc56edb137f3923b34f0b6451a5387402aa",
}

# Public release from the app's README. The normal dist uses the legacy pack.
# Take only the pinned, non-executable data blocks from the public release.
# The browser never needs a third-party host to open or search the library.
PORTABLE_URL = "https://pharmacalc.bountifulhornbill2.chatgpt.site/PharmaDesk"
BLOCKS_SHA256 = "3153922a6fcde6517776f27e835cb0a28be6f819389e79f83481151f36445535"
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
HEAD = """<script>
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
  const host = location.protocol === "file:" ? "https://long-pharmadesk.vercel.app" : "";
  document.querySelector(".pc-intro a").href = host + (en ? "/portfolio?lang=en#pharmacalc" : "/portfolio#pharmacalc");
  document.querySelector(".pc-intro span").textContent = en
    ? "Free · Not clinically validated" : "Miễn phí · Chưa thẩm định lâm sàng";
  const url = new URL(location.href);
  if (url.searchParams.has("lang") && url.searchParams.get("lang") !== lang) {
    url.searchParams.set("lang", lang);
    history.replaceState(history.state, "", url);
  }
}).observe(document.documentElement, {attributes:true, attributeFilter:["lang"]});
</script>"""


def publish_library(target, portable):
    """Validate the entire public edition before publishing any drug data."""
    pairs = re.findall(rb'<script type="application/octet-stream" id="rx-([0-9a-f]{64})">'
                       rb'([A-Za-z0-9+/=]+)</script>', portable)
    digest = sha256()
    for key, data in pairs:
        digest.update(key + b":" + data + b"\n")
    if digest.hexdigest() != BLOCKS_SHA256:
        raise ValueError("Unexpected PharmaCalc public library package")
    blocks = {key.decode(): data.decode() for key, data in pairs}

    def unpack(info):
        key, size = info["sha256"], info["size"]
        name = key + ".json"
        with ZipFile(BytesIO(base64.b64decode(blocks[key], validate=True))) as archive:
            if archive.namelist() != [name] or archive.getinfo(name).file_size != size:
                raise ValueError("Unexpected PharmaCalc record group")
            raw = archive.read(name)
        if sha256(raw).hexdigest() != key:
            raise ValueError("Corrupt PharmaCalc record group")
        # Keep the catalog URL for users with the previous shell still open.
        (target / name).write_bytes(raw)
        return raw

    index = unpack(PUBLIC_LIBRARY["catalog"])
    catalog = json.loads(index)
    count = 0
    for group in catalog["chunks"]["records"]["files"]:
        records = json.loads(unpack(group))
        if not all(isinstance(sections, list) and sections for sections in records):
            raise ValueError("Empty PharmaCalc monograph")
        count += len(records)
    if count != len(catalog["records"]) or count < 1825:
        raise ValueError("Incomplete PharmaCalc public library")
    return index, blocks


def integrate(page, index, blocks=None):
    legacy = (f'<script id="pharma-database" type="application/octet-stream" '
              f'data-format="gcm" data-sha256="{LEGACY_PACK}"></script>')
    if blocks is None:
        info = dict(PUBLIC_LIBRARY, catalogBase64=base64.b64encode(index).decode())
    else:
        info = {"catalog": PUBLIC_LIBRARY["catalog"], "inline": True}
    library = (f'<script id="pharma-database" type="application/json" '
               f'data-format="open" data-sha256="{CATALOG}">'
               + json.dumps(info, separators=(",", ":")) + "</script>")
    if blocks is not None:
        library += "".join(f'<script type="application/octet-stream" id="rx-{key}">{data}</script>'
                           for key, data in blocks.items())
        page = page.replace('<link rel="manifest" href="./manifest.webmanifest">'
                            '<link rel="apple-touch-icon" href="./icon-180.png">', '')
        page = page.replace('if(location.protocol!=="file:" && "serviceWorker" in navigator) '
                            'navigator.serviceWorker.register("./sw.js").catch(()=>{});', '')
    # Change UI copy, including translation keys, but preserve the original
    # PharmaDesk model, file formats, device data and clinical calculations.
    for phrase in [
        "dùng PharmaDesk.",
        "ứng dụng PharmaDesk.",
        "the PharmaDesk tab or app.",
        "PharmaDesk không tự gửi",
        "PharmaDesk does not send",
        "khỏi PharmaDesk trên",
        "from PharmaDesk on",
    ]:
        page = page.replace(phrase, phrase.replace("PharmaDesk", "PharmaCalc"))
    for old, new in [
        ("On the web, sign in with the same ChatGPT account to sync your pins and order.",
         "This edition saves your pins and their order in this browser."),
        ("Trên web, đăng nhập cùng tài khoản ChatGPT để đồng bộ mã công cụ và thứ tự ghim.",
         "Bản này lưu danh sách và thứ tự ghim trong trình duyệt trên thiết bị của bạn."),
        ("Đồng bộ tùy chọn", "Đồng bộ tùy chọn trên ChatGPT Sites"),
        ("Trang web sử dụng ChatGPT Sites để xác thực và dịch vụ lưu trữ của Sites.",
         "Bản trên portfolio không dùng dịch vụ đăng nhập và đồng bộ của ChatGPT Sites."),
    ]:
        page = page.replace(old, new)
    # Only the actual integration points are mandatory. Changes to optional
    # help text or to the number of translated labels must not block a release.
    for old, new in [
        (legacy, library),
        ("globalThis.localStorage?.getItem(", "portfolioLanguage("),
    ]:
        if page.count(old) != 1:
            raise ValueError("Check PharmaCalc integration for " + old)
        page = page.replace(old, new)
    # The ICU simulations contain their own HTML documents, including head
    # and body tags. Insert the portfolio controls in the outer shell only.
    shell, root, app = page.partition('<div id="app"></div>')
    if not root or shell.count("<head>") != 1 or shell.count("<body>") != 1:
        raise ValueError("Check PharmaCalc document shell")
    return shell.replace("<head>", "<head>" + HEAD).replace("<body>", "<body>" + BANNER) + root + app


def latest():
    """The release branch only moves after both editions pass browser tests."""
    with urlopen(REPO + "portfolio-release/release.json", timeout=5) as response:
        release = json.loads(response.read(4096))
    for key in ("revision", "source"):
        if not re.fullmatch("[0-9a-f]{40}", release[key]):
            raise ValueError("Invalid PharmaCalc revision")
    hashes = release["files"]
    if set(hashes) != set(FILES) or not all(re.fullmatch("[0-9a-f]{64}", h) for h in hashes.values()):
        raise ValueError("Invalid PharmaCalc distribution")
    return release


def download(url, attempts=3, timeout=45):
    for attempt in range(attempts):
        try:
            with urlopen(url, timeout=timeout) as response:
                return response.read()
        except (URLError, TimeoutError):
            if attempt + 1 == attempts:
                raise
            sleep(1 + attempt)


def build(target, source=None, portable=None, *, release=None, live=False):
    target.mkdir(parents=True, exist_ok=True)
    if portable:
        index, blocks = publish_library(target, portable.read_bytes())
    else:
        try:
            index, blocks = publish_library(target, download(PORTABLE_URL, attempts=2, timeout=25))
        except (URLError, TimeoutError, ValueError):
            # The previous deployment contains the identical public blocks.
            # Verify every digest again and never run scripts from either host.
            backup = "https://long-pharmadesk.vercel.app/pharmacalc/snapshot/day-du.html"
            index, blocks = publish_library(target, download(backup))

    hashes = release["files"] if release else FILES
    revision = release["revision"] if release else REVISION
    base = f"{REPO}{revision}/dist/"

    def install(name):
        if source:
            content = (source / name).read_bytes()
        elif live:
            content = download(base + name, attempts=1, timeout=15)
        else:
            content = download(base + name)
        if sha256(content).hexdigest() != hashes[name]:
            raise ValueError(f"Checksum mismatch for PharmaCalc {name}")
        if name == "index.html":
            page = content.decode()
            (target / "day-du.html").write_text(integrate(page, index, blocks), encoding="utf-8")
            content = integrate(page, index).encode()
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
    cache_key = re.compile(r"const cacheName = prefix \+ '[0-9a-f]{12}:' \+ handbookHash;")
    if script.count(LEGACY_PACK) != 1 or len(cache_key.findall(script)) != 1:
        raise ValueError("Check PharmaCalc service worker")
    cache_id = sha256((target / "index.html").read_bytes() + worker.read_bytes()
                      + (target / "manifest.webmanifest").read_bytes()).hexdigest()[:12]
    script = script.replace(LEGACY_PACK, "catalog:" + CATALOG)
    script = cache_key.sub(f"const cacheName = prefix + '{cache_id}:' + handbookHash;", script)
    worker.write_text(script, encoding="utf-8")


if __name__ == "__main__":
    build(*(Path(arg) for arg in sys.argv[1:]))
