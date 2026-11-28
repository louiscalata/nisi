# Consume Nisi from GitHub

Projects consume Nisi from a pinned [GitHub Release](https://github.com/louiscalata/nisi/releases). GitHub Releases are the only distribution channel for consumers. Nisi will not be published to npm or PyPI.

Copy [`scripts/vendor-sync.py`](../scripts/vendor-sync.py) into your project's `scripts/` directory and record its source path. The script uses only the Python standard library and supports Python 3.9 and later.

Run these commands from the consumer's checkout and use a dedicated vendor directory. If this is your first v0.3.2 sync, put the [v0.3.2 manifest](release-manifests/v0.3.2/manifest.json) in `vendor/nisi/` first. That release predates the manifest asset.

```sh
python3 scripts/vendor-sync.py sync --tag v0.3.2 --dest vendor/nisi
python3 scripts/vendor-sync.py check --dest vendor/nisi
```

Before committing the bundle, add this rule to the consumer's `.gitattributes` after any general text or line-ending rules. Adjust the path if you use a different vendor directory.

```gitattributes
vendor/nisi/package/** -text !eol
```

On Windows, stage the generated bundle, then set the CLI's index mode to `100755` before committing so POSIX CI can verify it.

```sh
git update-index --chmod=+x vendor/nisi/package/bin/nisi.mjs
```

Commit the generated `manifest.json` and `package/` together. The schema 1 manifest pins the release version and source commit, the archive URL, size and SHA-256, and the SHA-256 of every file under `package/`. Sync fetches `nisi-<version>.tgz` from the tag's GitHub Release. It checks the archive's size and hash before reading the tarball, then verifies the staged package and its `package.json` name, version, license, and `engines.node` against the manifest. Use the script for every refresh, and never edit `package/` by hand. Sync stops if it finds unlisted entries or if the destination changes while the new bundle is being staged.

For the already-pinned tag, sync uses the committed manifest. For a new pin or a bump, it reads `manifest.json` from the new tag's release assets. Release maintainers publish that schema 1 manifest with the archive, with the full tagged commit and file hashes for the exact published bytes.

For an offline sync, pass `--archive /path/to/nisi-<version>.tgz` and point it at the archive file itself. If the destination does not already pin that tag, put the matching release `manifest.json` next to the local archive. To bump, run `sync` with the new tag, review the generated manifest and package diff, then commit both. Update any consumer-specific version or manifest hash checks as part of that bump.

Run `check` in CI. It works offline and fails on changed, missing, or extra entries, mismatched `package.json` fields listed above, and a missing owner execute bit on `package/bin/nisi.mjs` on POSIX. Run the CLI with `node vendor/nisi/package/bin/nisi.mjs` or use the relative imports in the [Workflow API guide](workflow-api.md).

## Recover an interrupted sync

Sync uses atomic directory moves that fail if the destination reappears, even when it is empty. This requires Windows or a filesystem with no-replace rename support on macOS or Linux. An interrupted sync or a failed rollback can leave a sibling `vendor/nisi.sync/` directory with the prior bundle in `previous/`. First confirm that no sync is still running for this destination. Run `check --dest vendor/nisi` and keep the destination in place if it passes. If the destination is missing or fails verification, run `check --dest vendor/nisi.sync/previous`. Once the backup passes, move any existing destination to an unused path and move `previous/` back to `vendor/nisi/`. If neither tree passes, inspect both before retrying. Move any remaining `vendor/nisi.sync/` directory aside and rerun sync with the intended tag. Keep the moved directories until `check` passes.
