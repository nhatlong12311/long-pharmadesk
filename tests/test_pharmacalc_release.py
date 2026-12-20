import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from api import calc


class PortfolioReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        directory = Path(temp.name)
        self.snapshot = {"revision": "1" * 40, "source": "2" * 40, "files": calc.pharmacalc.FILES}
        (directory / "release.json").write_text(json.dumps(self.snapshot))
        (directory / "day-du.html").write_bytes(b"deployed edition")
        state = patch.multiple(calc, SNAPSHOT=directory, active=None, refresh_at=0)
        state.start()
        self.addCleanup(state.stop)
        self.client = calc.app.test_client()

    def test_outage_on_cold_start_and_offline_download(self):
        with patch.object(calc.pharmacalc, "latest", side_effect=TimeoutError), self.assertLogs():
            response = self.client.get("/?asset=PharmaDesk.html")
            self.assertEqual(response.data, b"deployed edition")
            self.assertEqual(response.headers["X-PharmaCalc-Source"], self.snapshot["source"])
            self.assertIn("PharmaCalc.html", response.headers["Content-Disposition"])

    def test_new_build_then_failed_refresh_keeps_previous_valid_bytes(self):
        release = {**self.snapshot, "source": "3" * 40, "files": {"index.html": "4" * 64}}

        def fake_build(folder, **kwargs):
            self.assertEqual(kwargs["release"], release)
            for name in calc.ASSETS:
                (folder / name).write_bytes(b"tested edition")

        with patch.object(calc.pharmacalc, "latest", return_value=release), \
                patch.object(calc.pharmacalc, "build", side_effect=fake_build):
            self.assertEqual(self.client.get("/?asset=day-du.html").data, b"tested edition")
            self.assertEqual(self.client.get("/?asset=version").json["bytes"], 14)
        calc.refresh_at = 0
        with patch.object(calc.pharmacalc, "latest", return_value={**release, "source": "5" * 40}), \
                patch.object(calc.pharmacalc, "build", side_effect=ValueError), self.assertLogs():
            response = self.client.get("/?asset=day-du.html")
            self.assertEqual(response.data, b"tested edition")
            self.assertEqual(response.headers["X-PharmaCalc-Source"], release["source"])

    def test_reject_untrusted_paths_and_invalid_checksums(self):
        self.assertEqual(self.client.get("/?asset=../release.json").status_code, 404)
        for change in ({"revision": "../../untrusted"}, {"files": {}},
                       {"files": {**calc.pharmacalc.FILES, "sw.js": "bad-digest"}}):
            raw = json.dumps({**self.snapshot, **change}).encode()
            with patch.object(calc.pharmacalc, "urlopen", return_value=io.BytesIO(raw)):
                with self.assertRaises(ValueError):
                    calc.pharmacalc.latest()
