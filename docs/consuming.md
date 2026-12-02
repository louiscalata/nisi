# Consume Nisi from GitHub

Projects consume Nisi from a pinned [GitHub Release](https://github.com/louiscalata/nisi/releases). GitHub Releases are the only distribution channel for consumers. Nisi will not be published to npm or PyPI.

Copy [`scripts/vendor-sync.py`](../scripts/vendor-sync.py) into your project's `scripts/` directory and record its source path. The script uses only the Python standard library and supports Python 3.9 and later.

Run these commands from the consumer's checkout and use a dedicated vendor directory. The v0.3.3 GitHub Release includes a schema 1 `manifest.json` asset. For the first sync from an older release, the existing v0.3.2 manifest can remain in place; sync reads the new release manifest when changing tags.

```sh
python3 scripts/vendor-sync.py sync --tag v0.3.3 --dest vendor/nisi
python3 scripts/vendor-sync.py check --dest vendor/nisi
```

Before committing the bundle, add this rule to the consumer's `.gitattributes` after any general text or line-ending rules. Adjust the path if you use a different vendor directory.

```gitattributes
vendor/nisi/** -text !eol
```

Add `/vendor/nisi.sync/` to `.gitignore` so Git leaves the sync workspace and retained backup out of commits.

On Windows, stage the generated bundle, then set the CLI's index mode to `100755` before committing so POSIX CI can verify it.

```sh
git update-index --chmod=+x vendor/nisi/package/bin/nisi.mjs
```

Commit the generated `manifest.json` and `package/` together. The schema 1 manifest pins the release version and source commit, the archive URL, size and SHA-256, and the SHA-256 of every file under `package/`. Sync fetches `nisi-<version>.tgz` from the tag's GitHub Release. It checks the archive's size and hash before reading the tarball, then verifies the staged package and its `package.json` name, version, license, and `engines.node` against the manifest. Use the script for every refresh, and never edit `package/` by hand. Sync stops if it finds unlisted entries or if the destination changes while the new bundle is being staged.

For the already-pinned tag, sync uses the manifest in the destination. Restore the committed manifest if it is missing or corrupt before retrying that tag. For a new pin or a bump, sync reads `manifest.json` from the new tag's release assets. Sync preserves the manifest bytes in both cases and accepts archives up to 64 MiB. Release maintainers publish that schema 1 manifest with the archive, with the full tagged commit and file hashes for the exact published bytes.

For an offline sync, pass `--archive /path/to/nisi-<version>.tgz` and point it at the archive file itself. If the destination does not already pin that tag, put the matching release `manifest.json` next to the local archive. To bump, run `sync` with the new tag, review the generated manifest and package diff, then commit both. Update any consumer-specific version or manifest hash checks as part of that bump.

Run `check` in CI. It works offline and requires `package/bin/nisi.mjs` on every platform and its owner execute bit on POSIX. It also fails on changed, missing, or extra entries and mismatches in the `package.json` fields listed above. Run the CLI with `node vendor/nisi/package/bin/nisi.mjs` or use the relative imports in the [Workflow API guide](workflow-api.md).

## Review a backup or recover an interrupted sync

Sync uses atomic directory moves that fail if the destination reappears, even when it is empty. This requires Windows or a filesystem with no-replace rename support on macOS or Linux. A successful replacement keeps the prior tree in `vendor/nisi.sync/previous/` because a process may still be writing to open files in that tree. Sync prints the backup path and exits successfully. Before clearing the workspace for the next sync, confirm that sync and any other writers have finished, run `check --dest vendor/nisi`, and inspect the backup. Move `vendor/nisi.sync/` aside to preserve the backup, or remove it once you have verified it can be discarded.

If publication fails and leaves a backup, check both `vendor/nisi` and `vendor/nisi.sync/previous`. If the destination is missing or fails verification and the backup passes, move any existing destination to an unused path and move `previous/` back to `vendor/nisi/`. If neither tree passes, inspect both before retrying. Move the remaining workspace aside before rerunning sync with the intended tag. Keep the moved directories until verification passes and any writes to the old tree have been accounted for.
