"""Exercise release sync with synthetic archives and no network."""

import hashlib
import io
import json
import os
import runpy
import stat
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("vendor-sync.py")
FILES = {"index.mjs": b"export {};\n", "bin/nisi.mjs": b"#!/usr/bin/env node\n"}


def release(directory, version, entries=None, *, files=None, **overrides):
    if files is None:
        metadata = {"name": "nisi", "version": version, "license": "Apache-2.0", "engines": {"node": ">=22"}}
        files = {**FILES, "package.json": json.dumps(metadata).encode("utf-8")}
    archive = directory / f"nisi-{version}.tgz"
    with tarfile.open(archive, "w:gz") as bundle:
        for name, data in entries if entries is not None else files.items():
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
        "files": {name: hashlib.sha256(data).hexdigest() for name, data in files.items()},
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
    def test_rejects_archive_with_too_many_directories(self):
        script = runpy.run_path(str(SCRIPT))
        with tempfile.TemporaryDirectory() as directory:
            archive_path = Path(directory) / "directories.tgz"
            with tarfile.open(archive_path, "w:gz") as archive:
                for number in range(4097):
                    info = tarfile.TarInfo(f"package/directory-{number}")
                    info.type = tarfile.DIRTYPE
                    archive.addfile(info)
            archive_data = archive_path.read_bytes()
            stage = Path(directory) / "stage"
            stage.mkdir()
            manifest = {
                "archive_bytes": len(archive_data),
                "archive_sha256": script["digest"](archive_data),
                "files": {},
            }
            with self.assertRaisesRegex(ValueError, "too many members"):
                script["unpack"](archive_data, stage, manifest)
            self.assertLess(len(list(stage.iterdir())), 4097)

    def test_rejects_compressed_archive_that_expands_past_limit(self):
        script = runpy.run_path(str(SCRIPT))
        with tempfile.TemporaryDirectory() as directory:
            archive_path = Path(directory) / "expanded.tgz"
            with tarfile.open(archive_path, "w:gz") as archive:
                member_size = script["MAX_EXTRACTED_BYTES"] // 2 + 1
                for name in ("first.bin", "second.bin"):
                    info = tarfile.TarInfo(f"package/{name}")
                    info.size = member_size
                    archive.addfile(info, io.BytesIO(b"x" * member_size))
            archive_data = archive_path.read_bytes()
            stage = Path(directory) / "stage"
            stage.mkdir()
            manifest = {
                "archive_bytes": len(archive_data),
                "archive_sha256": script["digest"](archive_data),
                "files": {"first.bin": "0" * 64, "second.bin": "1" * 64},
            }
            self.assertLess(len(archive_data), 1024 * 1024)
            with self.assertRaisesRegex(ValueError, "Extracted package exceeds"):
                script["unpack"](archive_data, stage, manifest)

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
        return result

    def sync(self, archive, version="0.3.2", error=None):
        return self.cli("sync", "--tag", f"v{version}", "--archive", str(archive), error=error)

    def test_sync_preserves_manifest_format_and_repairs_from_existing_pin(self):
        self.sync(self.archive)
        self.assertEqual(self.pin.read_bytes(), self.release_pin.read_bytes())
        if os.name == "posix":
            self.assertEqual((self.dest / "package/bin/nisi.mjs").stat().st_mode & 0o111, 0o111)
        compact_pin = json.dumps(json.loads(self.pin.read_bytes()), separators=(",", ":")).encode("utf-8")
        self.pin.write_bytes(compact_pin)
        self.release_pin.unlink()
        (self.dest / "package/index.mjs").write_bytes(b"changed")
        self.sync(self.archive)
        self.assertEqual(self.pin.read_bytes(), compact_pin)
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

    def test_check_rejects_manifest_license_or_node_requirement_mismatch(self):
        self.sync(self.archive)
        manifest = json.loads(self.pin.read_bytes())
        for field, value, error in (
            ("license", "MIT", "license does not match"),
            ("node_requirement", ">=99", "engines.node does not match"),
        ):
            with self.subTest(field=field):
                self.pin.write_text(json.dumps({**manifest, field: value}), encoding="utf-8")
                self.cli("check", error=error)

    @unittest.skipUnless(os.name == "posix", "POSIX execute bits")
    def test_check_rejects_cli_missing_owner_execute_bit(self):
        self.sync(self.archive)
        cli = self.dest / "package/bin/nisi.mjs"
        cli.chmod(stat.S_IMODE(cli.stat().st_mode) & ~stat.S_IXUSR)
        self.cli("check", error="Expected an owner-executable CLI")

    def test_windows_check_requires_cli_without_requiring_execute_bits(self):
        self.sync(self.archive)
        check = runpy.run_path(str(SCRIPT))["check"]
        cli = self.dest / "package/bin/nisi.mjs"
        cli.chmod(0o644)
        with patch.dict(check.__globals__, os=SimpleNamespace(name="nt")):
            manifest = check(self.dest)
            cli.unlink()
            cli.parent.rmdir()
            del manifest["files"]["bin/nisi.mjs"]
            self.pin.write_text(json.dumps(manifest), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Manifest must include bin/nisi.mjs"):
                check(self.dest)

    @unittest.skipUnless(os.name == "posix", "POSIX directory permissions")
    def test_sync_reports_publication_and_retains_readonly_backup(self):
        self.sync(self.archive)
        old_pin = self.pin.read_bytes()
        (self.dest / "package/bin").chmod(0o555)
        archive, new_pin = release(self.root, "0.4.0")
        previous = self.dest.with_suffix(".sync") / "previous"
        result = self.sync(archive, "0.4.0")
        self.assertIn("Published", result.stderr)
        self.assertIn(f"Previous bundle retained at {previous}", result.stderr)
        self.assertEqual(self.pin.read_bytes(), new_pin.read_bytes())
        self.assertEqual((previous / "manifest.json").read_bytes(), old_pin)
        self.cli("check")

    def test_sync_bumps_to_the_new_tag(self):
        self.sync(self.archive)
        archive, pin = release(self.root, "0.4.0")
        pin.write_bytes(json.dumps(json.loads(pin.read_bytes())).encode("utf-8") + b"\r\n")
        self.sync(archive, "0.4.0")
        self.assertEqual(self.pin.read_bytes(), pin.read_bytes())
        self.cli("check")

    def test_sync_rejects_missing_or_mislabeled_package_metadata(self):
        self.sync(self.archive)
        old_pin = self.pin.read_bytes()
        cases = (
            (FILES, "Manifest must include package.json"),
            ({**FILES, "package.json": b'{"name":"other","version":"0.4.0"}'}, "name or version does not match"),
            ({**FILES, "package.json": b'{"name":"nisi","version":"0.3.2"}'}, "name or version does not match"),
            ({**FILES, "package.json": b'{"name":"nisi","name":"nisi","version":"0.4.0"}'}, "Duplicate JSON key"),
        )
        for files, error in cases:
            with self.subTest(files=files):
                archive, _ = release(self.root, "0.4.0", files=files)
                self.sync(archive, "0.4.0", error=error)
                self.assertEqual(self.pin.read_bytes(), old_pin)
                self.cli("check")

    def test_failed_sync_leaves_the_old_pin_and_package_intact(self):
        self.sync(self.archive)
        old_pin = self.pin.read_bytes()
        files = {**FILES, "package.json": b'{"name": "nisi", "version": "0.4.0"}'}
        cases = (
            (list(files.items()) + [("../escape", b"outside")], {}, "Unsafe package path"),
            ([("index.mjs", None)], {}, "Unexpected archive entry"),
            (list({**files, "index.mjs": b"changed"}.items()), {}, "File hash mismatch"),
            (list(files.items()), {"archive_sha256": "0" * 64}, "SHA-256 mismatch"),
        )
        for entries, overrides, error in cases:
            with self.subTest(error=error):
                archive, _ = release(self.root, "0.4.0", entries, **overrides)
                self.sync(archive, "0.4.0", error=error)
                self.assertEqual(self.pin.read_bytes(), old_pin)
                self.cli("check")

    def test_publication_failure_restores_the_old_bundle_and_allows_retry(self):
        self.sync(self.archive)
        old_pin = self.pin.read_bytes()
        archive, new_pin = release(self.root, "0.4.0")
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        work = self.dest.with_suffix(".sync")

        for failure in (KeyboardInterrupt, OSError):
            with self.subTest(failure=failure):

                def interrupt_move(source, target, failure=failure):
                    if source == work / "next":
                        raise failure("publication failed")
                    script["rename_no_replace"](source, target)

                with patch.dict(sync.__globals__, rename_no_replace=interrupt_move), self.assertRaises(failure):
                    sync("v0.4.0", self.dest, archive)
                self.assertEqual(self.pin.read_bytes(), old_pin)
                self.assertFalse(work.exists())
                self.cli("check")

        self.sync(archive, "0.4.0")
        self.assertEqual(self.pin.read_bytes(), new_pin.read_bytes())

    def test_interrupted_backup_move_leaves_the_backup_for_recovery(self):
        self.sync(self.archive)
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        original = script["check"](self.dest)
        previous = self.dest.with_suffix(".sync") / "previous"

        def interrupt_after_move(source, target):
            script["rename_no_replace"](source, target)
            if target == previous:
                raise KeyboardInterrupt

        with patch.dict(sync.__globals__, rename_no_replace=interrupt_after_move), self.assertRaises(KeyboardInterrupt):
            sync("v0.3.2", self.dest, self.archive)
        self.assertFalse(self.dest.exists())
        self.assertEqual(script["check"](previous), original)

    def test_backup_collision_does_not_restore_a_competing_directory(self):
        self.sync(self.archive)
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        original = script["check"](self.dest)
        previous = self.dest.with_suffix(".sync") / "previous"
        moved = self.dest.with_name("moved")

        def collide_at_previous(source, target):
            if target == previous:
                source.rename(moved)
                target.mkdir()
            script["rename_no_replace"](source, target)

        with patch.dict(sync.__globals__, rename_no_replace=collide_at_previous), self.assertRaises(OSError):
            sync("v0.3.2", self.dest, self.archive)
        self.assertFalse(self.dest.exists())
        self.assertEqual(list(previous.iterdir()), [])
        self.assertEqual(script["check"](moved), original)

    def test_rollback_collision_preserves_the_competing_destination_and_backup(self):
        self.sync(self.archive)
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        original = script["check"](self.dest)
        work = self.dest.with_suffix(".sync")

        def collide_on_rollback(source, target):
            if source == work / "next":
                raise KeyboardInterrupt
            if source == work / "previous":
                target.mkdir()
            script["rename_no_replace"](source, target)

        with patch.dict(sync.__globals__, rename_no_replace=collide_on_rollback), self.assertRaises(FileExistsError):
            sync("v0.3.2", self.dest, self.archive)
        self.assertEqual(list(self.dest.iterdir()), [])
        self.assertEqual(script["check"](work / "previous"), original)

    def test_publication_failure_preserves_backup_when_destination_reappears(self):
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        for nonempty in (False, True):
            sync("v0.3.2", self.dest.with_name(str(nonempty)), self.archive)
        archive, _ = release(self.root, "0.4.0")

        for nonempty in (False, True):
            with self.subTest(nonempty=nonempty):
                dest = self.dest.with_name(str(nonempty))
                old_manifest = script["check"](dest)
                work = dest.with_suffix(".sync")

                def interrupt_publication(source, target, work=work, nonempty=nonempty):
                    if source == work / "next":
                        target.mkdir()
                        if nonempty:
                            (target / "other").write_bytes(b"concurrent destination")
                    script["rename_no_replace"](source, target)

                with patch.dict(sync.__globals__, rename_no_replace=interrupt_publication):
                    with self.assertRaises(FileExistsError):
                        sync("v0.4.0", dest, archive)
                self.assertEqual(script["check"](work / "previous"), old_manifest)
                if nonempty:
                    self.assertEqual((dest / "other").read_bytes(), b"concurrent destination")
                else:
                    self.assertEqual(list(dest.iterdir()), [])

    def test_sync_preserves_extra_entry_added_during_staging(self):
        self.sync(self.archive)
        archive, _ = release(self.root, "0.4.0")
        script = runpy.run_path(str(SCRIPT))
        old_manifest = script["check"](self.dest)
        sync = script["sync"]
        extra = self.dest / "extra"

        def add_file_before_backup(source, target):
            if source == self.dest:
                extra.write_bytes(b"added during staging")
            script["rename_no_replace"](source, target)

        with patch.dict(sync.__globals__, rename_no_replace=add_file_before_backup):
            with self.assertRaisesRegex(ValueError, "Expected a dedicated vendor destination"):
                sync("v0.4.0", self.dest, archive)
        self.assertEqual(extra.read_bytes(), b"added during staging")
        extra.unlink()
        self.assertEqual(script["check"](self.dest), old_manifest)
        self.assertFalse(self.dest.with_suffix(".sync").exists())

    @unittest.skipUnless(os.name == "posix", "POSIX permissions")
    def test_sync_preserves_permission_changes_during_staging(self):
        self.sync(self.archive)
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        original = script["check"](self.dest)

        for path in (self.dest, self.pin):
            with self.subTest(path=path.name):
                changed = stat.S_IMODE(path.stat().st_mode) ^ stat.S_IWGRP

                def chmod_before_backup(source, target, path=path, changed=changed):
                    if source == self.dest:
                        path.chmod(changed)
                    script["rename_no_replace"](source, target)

                with (
                    patch.dict(sync.__globals__, rename_no_replace=chmod_before_backup),
                    self.assertRaisesRegex(ValueError, "changed during staging"),
                ):
                    sync("v0.3.2", self.dest, self.archive)
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), changed)
                self.assertEqual(script["check"](self.dest), original)
                self.assertFalse(self.dest.with_suffix(".sync").exists())

    def test_sync_preserves_package_file_added_to_manifest_only_destination(self):
        self.dest.mkdir(parents=True)
        self.pin.write_bytes(self.release_pin.read_bytes())
        archive, _ = release(self.root, "0.4.0")
        script = runpy.run_path(str(SCRIPT))
        sync = script["sync"]
        package = self.dest / "package"

        def add_package_file(source, target):
            if source == self.dest:
                package.write_bytes(b"added during staging")
            script["rename_no_replace"](source, target)

        with patch.dict(sync.__globals__, rename_no_replace=add_package_file):
            with self.assertRaisesRegex(ValueError, "package directory"):
                sync("v0.4.0", self.dest, archive)
        self.assertEqual(package.read_bytes(), b"added during staging")
        self.assertEqual(json.loads(self.pin.read_bytes())["version"], "0.3.2")
        self.assertFalse(self.dest.with_suffix(".sync").exists())
        package.unlink()
        self.sync(archive, "0.4.0")
        self.cli("check")

    def test_existing_sync_workspace_is_preserved_for_recovery(self):
        self.sync(self.archive)
        work = self.dest.with_suffix(".sync")
        work.mkdir()
        previous = self.dest.rename(work / "previous")
        self.sync(self.archive, error="Sync workspace already exists")
        self.assertFalse(self.dest.exists())

        previous.rename(self.dest)
        work.rename(work.with_suffix(".saved"))
        self.sync(self.archive)
        self.cli("check")

    def test_local_archive_read_stops_after_the_pinned_size_plus_one(self):
        sync = runpy.run_path(str(SCRIPT))["sync"]
        data = self.archive.read_bytes()
        reader = io.BytesIO(data + b"oversized archive")
        open_path = Path.open

        def open_archive(path, *args, **kwargs):
            return reader if path == self.archive else open_path(path, *args, **kwargs)

        with (
            patch.object(Path, "open", open_archive),
            patch.object(reader, "read", wraps=reader.read) as read,
            self.assertRaisesRegex(ValueError, "Archive size or SHA-256 mismatch"),
        ):
            sync("v0.3.2", self.dest, self.archive)
        read.assert_called_once_with(len(data) + 1)
        self.assertFalse(self.dest.exists())

    def test_unsupported_archive_sizes_are_rejected_before_downloading(self):
        script = runpy.run_path(str(SCRIPT))
        manifest = json.loads(self.release_pin.read_bytes())
        for size in (script["MAX_ARCHIVE_BYTES"] + 1, sys.maxsize + 1):
            with self.subTest(size=size):
                pin = json.dumps({**manifest, "archive_bytes": size}).encode("utf-8")
                self.release_pin.write_bytes(pin)
                self.sync(self.archive, error="Invalid archive size")
                with (
                    patch("urllib.request.OpenerDirector.open", return_value=io.BytesIO(pin)) as opener,
                    self.assertRaisesRegex(ValueError, "Invalid archive size"),
                ):
                    script["sync"]("v0.3.2", self.dest, None)
                opener.assert_called_once()

    def test_download_uses_the_tag_manifest_and_github_archive(self):
        sync = runpy.run_path(str(SCRIPT))["sync"]
        data = self.archive.read_bytes()
        reader = io.BytesIO(data)
        with (
            patch("urllib.request.OpenerDirector.open") as opener,
            patch.object(reader, "read", wraps=reader.read) as read,
        ):
            opener.side_effect = [io.BytesIO(self.release_pin.read_bytes()), reader]
            sync("v0.3.2", self.dest, None)
        read.assert_called_once_with(len(data) + 1)
        root = "https://github.com/louiscalata/nisi/releases/download/v0.3.2"
        self.assertEqual(
            [call.args[0] for call in opener.call_args_list], [f"{root}/manifest.json", f"{root}/nisi-0.3.2.tgz"]
        )
        self.cli("check")


if __name__ == "__main__":
    unittest.main()
