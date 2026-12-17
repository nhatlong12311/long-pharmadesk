"""Vercel-only static apps linked by the personal portfolio."""

from pathlib import Path
import shutil
import subprocess
import sys

from pharmacalc import build as build_pharmacalc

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
    build_pharmacalc(output / "pharmacalc")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
