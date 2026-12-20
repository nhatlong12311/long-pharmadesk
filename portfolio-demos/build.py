"""Vercel-only static apps linked by the personal portfolio."""

from pathlib import Path
import shutil
import subprocess
import sys

import json
import pharmacalc

HERE = Path(__file__).resolve().parent


def build(output):
    output.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(HERE / "portfolio-long.jpg", output / "portfolio-long.jpg")
    protocol = "de-cuong-vancomycin"
    (output / protocol).mkdir(exist_ok=True, parents=True)
    for asset in ("index.html", "de-cuong-vancomycin-icu.pdf"):
        shutil.copyfile(HERE / protocol / asset, output / protocol / asset)

    demos = output / "demos"
    for name in ("lich-cong-tac", "kiem-ke-tt", "pharmadesk"):
        folder = demos / name
        folder.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(HERE / name / "index.html", folder / "index.html")
    subprocess.run([sys.executable, str(HERE / "kiem-ke" / "build_demo.py"),
                    str(demos / "kiem-ke")], check=True)
    # Keep an independent last-known-good copy in every Vercel deployment.
    # The digest-addressed drug JSON stays static at the original paths.
    folder = output / "pharmacalc"
    try:
        release = pharmacalc.latest()
        pharmacalc.build(folder, release=release)
    except Exception as error:
        print("Using the pinned PharmaCalc snapshot:", error, flush=True)
        pharmacalc.build(folder)
        release = {"source": pharmacalc.REVISION, "revision": pharmacalc.REVISION,
                   "files": pharmacalc.FILES}
    snapshot = folder / "snapshot"
    snapshot.mkdir(exist_ok=True)
    for name in (*pharmacalc.FILES, "day-du.html"):
        shutil.copyfile(folder / name, snapshot / name)
    (snapshot / "release.json").write_text(json.dumps(release), encoding="utf-8")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
