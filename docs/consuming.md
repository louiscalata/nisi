# Consume Nisi from GitHub

Projects consume Nisi from a pinned [GitHub Release](https://github.com/louiscalata/nisi/releases). GitHub Releases are the only distribution channel for consumers. Nisi will not be published to npm or PyPI.

Copy [`scripts/vendor-sync.py`](../scripts/vendor-sync.py) into your project's `scripts/` directory and record its source path. The script uses only the Python standard library and supports Python 3.9 and later.

Run these commands from the consumer's checkout and use a dedicated vendor directory. If this is your first v0.3.2 sync, put the [v0.3.2 manifest](release-manifests/v0.3.2/manifest.json) in `vendor/nisi/` first. That release predates the manifest asset.

```sh
python3 scripts/vendor-sync.py sync --tag v0.3.2 --dest vendor/nisi
python3 scripts/vendor-sync.py check --dest vendor/nisi
```

Commit the generated `manifest.json` and `package/` together. The schema 1 manifest pins the release version and source commit, the archive URL, size and SHA-256, and the SHA-256 of every file under `package/`. Sync fetches `nisi-<version>.tgz` from the tag's GitHub Release. It checks the archive's size and hash before reading the tarball, then verifies the full staged package against the manifest before replacing the vendor directory. Use the script for every refresh, and never edit `package/` by hand.

For the already-pinned tag, sync uses the committed manifest. For a new pin or a bump, it reads `manifest.json` from the new tag's release assets. Release maintainers publish that schema 1 manifest with the archive, with the full tagged commit and file hashes for the exact published bytes.

For an offline sync, pass `--archive /path/to/nisi-<version>.tgz`. If the destination does not already pin that tag, put the matching release `manifest.json` next to the local archive. To bump, run `sync` with the new tag, review the generated manifest and package diff, then commit both. Update any consumer-specific version or manifest hash checks as part of that bump.

Run `check` in CI. It works offline and fails on changed, missing, or extra entries. The consumer runs the CLI with `node vendor/nisi/package/bin/nisi.mjs` or imports from the vendored `package/` tree.
