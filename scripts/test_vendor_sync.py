"""Exercise release sync with synthetic archives and no network."""

import hashlib
import io
import json
import runpy
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("vendor-sync.py")
FILES = {"index.mjs": b"export {};\n", "bin/nisi.mjs": b"#!/usr/bin/env node\n"}


def release(directory, version, entries=None, **overrides):
    archive = directory / f"nisi-{version}.tgz"
    with tarfile.open(archive, "w:gz") as bundle:
        for name, data in entries if entries is not None else FILES.items():
            member = tarfile.TarInfo(f"package/{name}")
            member.mode = 0o755 if name.startswith("bin/") else 0o644
            if data is None:
                member.type = tarfile.SYMTYPE
                member.linkname = "index.mjs"
                bundle.addfile(member)
            else:
                member.size = len(data)
                bundle.addfile(member, io.BytesIO(data))
    base = "https://github.com/louiscalata/nisi/releases"
    manifest = {
        "archive_bytes": archive.stat().st_size,
        "archive_sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "archive_url": f"{base}/download/v{version}/{archive.name}",
        "files": {name: hashlib.sha256(data).hexdigest() for name, data in FILES.items()},
        "license": "Apache-2.0",
        "name": "nisi",
        "node_requirement": ">=22",
        "schema": 1,
        "source_commit": "1" * 40,
        "source_url": f"{base}/tag/v{version}",
        "version": version,
    }
    manifest.update(overrides)
    pin = directory / "manifest.json"
    pin.write_bytes((json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8"))
    return archive, pin


class VendorSyncTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.dest = self.root / "vendor" / "nisi"
        self.pin = self.dest / "manifest.json"
        self.archive, self.release_pin = release(self.root, "0.3.2")

    def cli(self, *args, error=None):
        result = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), *args, "--dest", str(self.dest)],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if error is None:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertEqual(result.returncode, 1, result.stderr)
            self.assertIn(error, result.stderr)

    def sync(self, archive, version="0.3.2", error=None):
        self.cli("sync", "--tag", f"v{version}", "--archive", str(archive), error=error)

    def test_sync_preserves_manifest_format_and_repairs_from_existing_pin(self):
        self.sync(self.archive)
        self.assertEqual(self.pin.read_bytes(), self.release_pin.read_bytes())
        self.release_pin.unlink()
        (self.dest / "package/index.mjs").write_bytes(b"changed")
        self.sync(self.archive)
        self.cli("check")

    def test_check_rejects_changed_missing_and_extra_entries(self):
        self.sync(self.archive)
        entry = self.dest / "package/index.mjs"
        entry.write_bytes(b"changed")
        self.cli("check", error="File hash mismatch")
        entry.unlink()
        self.cli("check", error="Package entries differ")
        entry.write_bytes(FILES["index.mjs"])
        (self.dest / "package/extra").mkdir()
        self.cli("check", error="Package entries differ")

    def test_sync_bumps_to_the_new_tag(self):
        self.sync(self.archive)
        archive, pin = release(self.root, "0.4.0")
        self.sync(archive, "0.4.0")
        self.assertEqual(self.pin.read_bytes(), pin.read_bytes())
        self.cli("check")

    def test_failed_sync_leaves_the_old_pin_and_package_intact(self):
        self.sync(self.archive)
        old_pin = self.pin.read_bytes()
        cases = (
            (list(FILES.items()) + [("../escape", b"outside")], {}, "Unsafe package path"),
            ([("index.mjs", None)], {}, "Unexpected archive entry"),
            ([("index.mjs", b"changed"), ("bin/nisi.mjs", FILES["bin/nisi.mjs"])], {}, "File hash mismatch"),
            (list(FILES.items()), {"archive_sha256": "0" * 64}, "SHA-256 mismatch"),
        )
        for entries, overrides, error in cases:
            with self.subTest(error=error):
                archive, _ = release(self.root, "0.4.0", entries, **overrides)
                self.sync(archive, "0.4.0", error=error)
                self.assertEqual(self.pin.read_bytes(), old_pin)
                self.cli("check")

    def test_download_uses_the_tag_manifest_and_github_archive(self):
        sync = runpy.run_path(str(SCRIPT))["sync"]
        with patch("urllib.request.OpenerDirector.open") as opener:
            opener.side_effect = [io.BytesIO(self.release_pin.read_bytes()), io.BytesIO(self.archive.read_bytes())]
            sync("v0.3.2", self.dest, None)
        root = "https://github.com/louiscalata/nisi/releases/download/v0.3.2"
        self.assertEqual(
            [call.args[0] for call in opener.call_args_list], [f"{root}/manifest.json", f"{root}/nisi-0.3.2.tgz"]
        )
        self.cli("check")


if __name__ == "__main__":
    unittest.main()
