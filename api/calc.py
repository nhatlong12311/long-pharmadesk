"""Serve only a tested PharmaCalc release, with the deployed edition as backup."""
import json
import logging
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from time import monotonic

from flask import Flask, Response, abort, request

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "portfolio-demos"))
import pharmacalc

app = Flask(__name__, static_folder=None)
SNAPSHOT = ROOT / "dist-vercel/pharmacalc/snapshot"
TYPES = {".png": "image/png", ".html": "text/html; charset=utf-8",
         ".webmanifest": "application/manifest+json", ".js": "text/javascript",
         ".txt": "text/plain; charset=utf-8"}
ASSETS = (*pharmacalc.FILES, "day-du.html")
lock = Lock()
active = None
refresh_at = 0


def load(release):
    """Finish verification before replacing any of the currently served bytes."""
    snapshot = json.loads((SNAPSHOT / "release.json").read_bytes())
    if release["files"] == snapshot["files"]:
        return release["source"], {name: SNAPSHOT / name for name in ASSETS}
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        pharmacalc.build(folder, portable=SNAPSHOT / "day-du.html", release=release, live=True)
        return release["source"], {name: (folder / name).read_bytes() for name in ASSETS}


def current():
    global active, refresh_at
    if active and monotonic() < refresh_at:
        return active
    with lock:
        if active and monotonic() < refresh_at:
            return active
        try:
            release = pharmacalc.latest()
            if not active or active[0] != release["source"]:
                active = load(release)
        except Exception:
            logging.exception("PharmaCalc refresh failed, retaining the last verified version")
            if not active:
                active = load(json.loads((SNAPSHOT / "release.json").read_bytes()))
        refresh_at = monotonic() + 60
        return active


def stream(asset):
    # The standalone HTML is much larger than the buffered response limit.
    size = 128 * 1024
    if isinstance(asset, Path):
        with asset.open("rb") as f:
            while chunk := f.read(size):
                yield chunk
    else:
        for start in range(0, len(asset), size):
            yield asset[start:start + size]


@app.route("/")
@app.route("/<path:path>")
def serve(path=""):
    name = request.args.get("asset", "")
    download = name == "PharmaDesk.html"
    if download:
        name = "day-du.html"
    if name not in ASSETS and name != "version":
        abort(404)
    source, assets = current()
    headers = {
        "X-PharmaCalc-Source": source, "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=0, must-revalidate",
        "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=60",
    }
    if name == "version":
        full = assets["day-du.html"]
        length = full.stat().st_size if isinstance(full, Path) else len(full)
        return Response(json.dumps({"source": source, "bytes": length}),
                        headers=headers, content_type="application/json")
    if download:
        headers["Content-Disposition"] = 'attachment; filename="PharmaCalc.html"'
    return Response(stream(assets[name]), headers=headers, content_type=TYPES[Path(name).suffix])
