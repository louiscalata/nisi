# Install and use

How to run, install and call Nisi. Back to the [documentation index](README.md).

## Run the demo

Nisi needs Node.js 22 or newer and has no runtime dependencies, so the [v0.3.3 release](https://github.com/louiscalata/nisi/releases/tag/v0.3.3) archive runs as it is. On macOS or Linux:

```bash
mkdir nisi-0.3.3 && cd nisi-0.3.3
curl -fsSLO https://github.com/louiscalata/nisi/releases/download/v0.3.3/nisi-0.3.3.tgz
curl -fsSLO https://github.com/louiscalata/nisi/releases/download/v0.3.3/SHA256SUMS
grep nisi-0.3.3.tgz SHA256SUMS | sed 's|../nisi-0.3.3-assets/||' | shasum -a 256 -c - &&
tar -xzf nisi-0.3.3.tgz &&      # unpacks into ./package
node --version &&              # v22 or newer
node package/bin/nisi.mjs --version &&
node package/bin/nisi.mjs demo
```

The published `SHA256SUMS` lists files under `../nisi-0.3.3-assets/`, so the command checks the archive's line using its local filename. On Linux, the pipeline also works with `sha256sum -c -` in place of `shasum -a 256 -c -`.

In Windows PowerShell, use the same steps with `curl.exe` and the built-in `tar`, and compare `(Get-FileHash nisi-0.3.3.tgz -Algorithm SHA256).Hash.ToLower()` with the hash on the `nisi-0.3.3.tgz` line of `SHA256SUMS`.

From source, `git clone --branch v0.3.3 --depth 1 https://github.com/louiscalata/nisi.git`, then run `node bin/nisi.mjs demo` inside `nisi`.

The demo drafts an intentionally incorrect JavaScript module, runs a syntax check and two assertions, repairs it once and collects a separate review result. It then writes a report to a temporary directory, verifies it by read-back and removes it. Run `node package/examples/workflow.mjs` (or `node examples/workflow.mjs` in a checkout) to keep the report.

The demo calls no model. It treats the candidate as data and never imports it. `--version` prints `0.3.3`, and a completed run prints:

```json
{
  "outcome": "COMPLETED",
  "code": null,
  "repairAttempts": 1,
  "reportStored": true,
  "modelCalls": 0
}
```

## Use Nisi in a project

Follow the [consumption guide](consuming.md) to pin a GitHub release and sync it into your project.

## Run Nisi's own checks

In a source checkout, run `npm ci`, then `npm run check`. `npm run check` and `npm test` need Python 3 on PATH as `python3` for the editor builder tests. The demo does not need them.

CI runs on Linux, Windows and macOS with Node.js 22 and 24. The [Windows hardware check](verification-v0.3-windows.md) covers one real PC.

## Commands

`node bin/nisi.mjs --help` lists the commands.

- `nisi demo` runs the fixed workflow above with no model call.
- `nisi local-model ENDPOINT AUTHOR_MODEL REVIEWER_MODEL` runs one fixed JSON task against a chat server on literal `127.0.0.1` or `[::1]` that you run. It evaluates JSON as data, runs no model-generated program and changes no repository. See [Local models and Jev](local-models.md).
- `nisi validate --journal FILE` or `nisi validate --data-dir DIR` checks a run journal or a directory of journals and workflow reports. `NISI_JOURNAL` or `NISI_DATA_DIR` supplies the path when you omit the flag. The summary does not include payloads. In a source checkout, `scripts/validate-real-data.sh` is the same command, and `--smoke` checks only the synthetic files in `fixtures/sample-data/`.

The command line does not run arbitrary repositories. Applications use the workflow, journal and store APIs directly.

## Call the library

See the [Workflow API](workflow-api.md) for an import example and adjust the path from your importing module to the synced package. The guide also covers the call shape, task fields and callbacks. A Nisi source checkout includes a runnable example at `examples/workflow.mjs`.

For the run journal and its store, see [Run journal and store](run-journal.md).
