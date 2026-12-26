"""Prepare a signed stable TT station offline, or verify it for GitHub Pages."""
from pathlib import Path
from hashlib import sha256
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import argparse
import base64
import json
import re
import shutil
import subprocess
import sys

here = Path(__file__).resolve().parent
public_key = here / "stable-public.pem"
artifacts = here / "release"
manifest = artifacts / "stable.json"
references = ("System", "System.Core", "System.Windows.Forms", "System.Drawing",
              "System.Web.Extensions", "System.Security", "System.IO.Compression")


def signed_bytes(version, digest):
    return f"TT-PRINT/STABLE/1\n{version}\n{digest}\n".encode("ascii")


def version_of(source):
    declared = re.search(rb'AssemblyVersion\("([0-9]+\.[0-9]+\.[0-9]+)\.0"\)', source)
    if not declared or b'const string Current = "' + declared[1] + b'";' not in source:
        raise ValueError("Version mismatch in station source")
    return declared[1].decode("ascii")


def verify(data, source, binary):
    version = version_of(source)
    digest = sha256(binary).hexdigest()
    if (data["version"] != version or data["sha256"] != digest or not binary.startswith(b"MZ")
            or len(binary) > 4 * 1024 * 1024 or data["sourceSha256"] != sha256(source).hexdigest()):
        raise ValueError("Station source, version or binary does not match release")
    with TemporaryDirectory() as tmp:
        sig = Path(tmp) / "signature"
        sig.write_bytes(base64.b64decode(data["signature"], validate=True))
        subprocess.run(["openssl", "dgst", "-sha256", "-verify", str(public_key), "-signature", str(sig)],
                       input=signed_bytes(version, digest), check=True)


def publish(package, dest):
    with ZipFile(package) as archive:
        source = archive.read("TramInNgam.cs")
    filename = f"TramInNgam-{version_of(source)}.exe"
    binary = artifacts / filename
    verify(json.loads(manifest.read_bytes()), source, binary.read_bytes())
    shutil.copyfile(manifest, dest / "stable.json")
    shutil.copyfile(binary, dest / filename)


def sign(key, compiler):
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        subprocess.run([sys.executable, str(here.parent / "build-pages.py"), tmp, "--station-only"], check=True)
        with ZipFile(next((work / "print-station").glob("Tram_in_ngam_Windows_*.zip"))) as archive:
            source = archive.read("TramInNgam.cs")
        version = version_of(source)
        if manifest.exists():
            previous = json.loads(manifest.read_bytes())["version"]
            if tuple(map(int, version.split("."))) <= tuple(map(int, previous.split("."))):
                raise ValueError("Assign a higher release number before signing")
        (work / "TramInNgam.cs").write_bytes(source)
        filename = f"TramInNgam-{version}.exe"
        subprocess.run([compiler, "/target:winexe", "/platform:anycpu", "/langversion:5", "/optimize+",
                        "/codepage:65001", "/out:" + filename, *["/r:" + r + ".dll" for r in references],
                        "TramInNgam.cs"], check=True, cwd=work)
        binary = (work / filename).read_bytes()
        digest = sha256(binary).hexdigest()
        signature = subprocess.run(["openssl", "dgst", "-sha256", "-sign", str(key)],
                                   input=signed_bytes(version, digest), stdout=subprocess.PIPE, check=True).stdout
        data = dict(version=version, sourceSha256=sha256(source).hexdigest(), sha256=digest,
                    signature=base64.b64encode(signature).decode())
        verify(data, source, binary)
        artifacts.mkdir(exist_ok=True)
        (artifacts / filename).write_bytes(binary)
        manifest.write_text(json.dumps(data, indent=2) + "\n", encoding="ascii")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--sign", required=True, type=Path, help="Offline private signing key, outside source control")
    cli.add_argument("--compiler", default="mcs", help="Trusted .NET Framework C# 5 compiler")
    args = cli.parse_args()
    sign(args.sign.resolve(), args.compiler)
