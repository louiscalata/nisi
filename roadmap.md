# Nisi roadmap

Source version: 0.3.3, [released on GitHub](https://github.com/louiscalata/nisi/releases/tag/v0.3.3)
on December 2, 2026. Nisi is not published on the npm registry. Shipped changes
are in [CHANGELOG.md](CHANGELOG.md) and the [release notes](docs/release-notes/).

## Direction

Put the portable operating rules of **initiate online code mode** into a usable
JavaScript Workflow Orchestrator: fixed scope and acceptance criteria, one author,
separate reviewers, deterministic checking tools, bounded repair, and outcomes
supported by records tied to the exact task and candidate. The assistant skill
remains operating instructions; the library can run without installing it.

Use the kitchen brigade to explain the process, with conventional developer
terms alongside each role. Louis owns the editorial voice and release decisions.

## Open

- [ ] Journal authentication R2: keyed authentication in a v2 journal format.
  It waits on a decision about the key owner and rotation. R1, the host-held
  anchor, is implemented; see [the journal anchor design](docs/design/journal-anchor.md).
- [ ] Measure matched tasks before claiming gains in quality, tokens, cost or speed.
  A confirmatory study needs independent repository tasks, measured
  project/context sizes, equal budgets, provider/cache controls, and independent
  acceptance. The reproducible entry point is
  [benchmarks/value/README.md](benchmarks/value/README.md).
- [ ] Broader model/server compatibility and real project workflow evaluation.
  Validate additional providers and native platforms in their actual hosts.
- [ ] Native Windows validation and a supported-platform matrix. Windows CI uses
  the self-hosted PC on pushes to `main` and GitHub-hosted runners on pull requests
  and manual runs; CI coverage alone does not establish a supported-platform matrix.
- [ ] Host-specific integration for applying candidates, actual independent
  author/reviewer isolation and durable production report storage.
- [ ] npm registry publication, if requested. `npm run check:cli-package` runs in
  CI and GitHub releases carry the package archive.

## Local-model compatibility

The HTTP integration does not invoke the LM Studio CLI, load models, or choose
models automatically. A trusted compatible local server and configured model
names are supplied by the host application.

## Boundaries

The engine validates adapter reports; it cannot prove callbacks are honest.
Candidate paths are logical snapshot names, not filesystem capabilities. The
file policy must mediate relevant reads, kind labels are caller declarations,
and revocation cannot recall bytes already returned. Native helper behavior
flags are self-reports. A loopback address does not prove local-only inference
or absence of forwarding and logging. Cancellation requires cooperative adapters
and cannot forcibly interrupt synchronous JavaScript or undo external effects.

Machine paths, credentials, model-service setup, private project architecture,
network-share routing and automatic model selection remain host responsibilities.
