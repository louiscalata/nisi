# Changelog

Changes to the public Nisi package are recorded here. This file describes the
public source tree and does not include private experiments.

## Unreleased

- Docs: fix the v0.3.3 quick-start checksum step to check the archive's line in the published `SHA256SUMS`.

- CLI: explain invalid `validate` and `local-model` arguments without printing input values.

## 0.3.3

Prepared from main after v0.3.2. See [release notes](docs/release-notes/v0.3.3.md) for scope and checks. Nisi is not published to the npm registry.

- Fix: reject malformed local-chat envelopes as invalid choices (PR #83; commit `faf6fae`).

- Security: cap cumulative extracted bytes and archive member count during vendor sync (PRs #141-142).

- Security: reject NaN validation limits and sanitize consent executor refusals; add consent boundary coverage (PRs #138-140).

- Tests: add bounded seeded fuzz checks for canonical JSON, workflow reports, and journal/store/anchor readers (PR #132).

- Docs and tooling: define the release manifest and GitHub release sync contract (PR #133).

- CLI: `nisi local-model` accepts optional `--timeout-ms` and `--reasoning-effort` flags (PR #143).

- Tests: `npm run test:fuzz` runs bounded, seeded checks for canonical JSON, workflow reports, and journal, store, and anchor readers. The Linux and Windows Node.js CI jobs run it as a separate step (PR #132).

- Docs: the README quick start and `docs/install.md` now point to the v0.3.3 archive and source tag. The quick start checks `SHA256SUMS`, extracts the archive and runs `node package/bin/nisi.mjs` directly; the Windows PowerShell instructions remain.

- Docs: the `qwen3.8-27b` 14/16 harder-task figures are now labeled as a historical v0.3.0 single-run result from 2026-11-07, not a current measurement. The raw files under `benchmarks/harder/results/` are unchanged. The planned re-measure was dropped (PR #74).

- Tests: the measured-results docs test now matches the published contract-matches, reported-tokens, and harder-task tables, not only accuracy / tokens/s / solved / AUC headers, and scans README, docs, and benchmarks. The two local-pilot tables now say each row is a single run (PR #73).

- Tests: the validate-data smoke-script test skips when `sh` is not available (PR #72). On native Windows, `sh` is often not on PATH, so the spawn failed and the rest of the file was 48 pass, 1 fail, and 6 skipped. Named-pipe validation and Windows link-swap behavior were fine. No production code changed.

## 0.3.2

Prepared 18 November 2026 from the commits on main after tag `v0.3.1`, including
#66 (journal-read hardening and host-held anchors), #68 (docs: `--tasks v2` is a
separate 42-task set), #69 (changelog note for UTF-8 editor portability) and #70
(test-only macOS fixture fix). Tagged `v0.3.2` and published as a GitHub Release
with `nisi-0.3.2.tgz`. Not published to the npm registry.

- Tests: journal-anchor fixtures canonicalize the temp root with `realpathSync` so hook path comparisons match the product, which realpaths directories. On macOS, `os.tmpdir()` is a `/var` symlink to `/private/var`, and 29 hook-based tests failed until this change. No production code changed (PR #70).
- `docs/editor/build-editor.py` reads supplied state and editor templates explicitly as UTF-8, then writes HTML as UTF-8 bytes. This preserves LF output across platform defaults without changing manuscript bytes, template interpretation or validation. Tests cover non-ASCII content, strict UTF-8, a BOM, and byte-for-byte reproduction (`tests/editor-encoding.py`, and additions in `tests/editor-builder.test.mjs`). The full suite, native Windows Node, hosted CI, structural and package checks, browser and release were **NOT_RUN** on that change.

- `readSerializedJournal` caps each descriptor read request at 1 GiB so a raised `maxBytes` or `Infinity` cannot wrap Node's signed 32-bit request length and report `READ` for a prefix. Shrinkage, like growth, now returns `FILE_CHANGED` when the byte count differs from the initial descriptor size. UTF-8 conversion errors, including the runtime string-length limit, return `REFUSED` with `READ_FAILED`. When UTF-8 conversion of an existing destination throws, `writeSerializedJournal` returns `REFUSED` with `EXISTING_INVALID` instead of throwing. Normal journal bytes and result fields are unchanged. The run-journal guide explains wrapped-filesystem behaviour, final-component-only symlink checks, and the unverified native Windows cases.
- New module `history/run-journal-anchor-v1.mjs` (import `nisi/history/run-journal-anchor`) implements review item R1, a host-held anchor that lets a host detect journal rollback and rewrite: `writeAnchoredJournal`, `verifyAnchoredJournal`, `adoptJournal`, `reanchorJournal`, `describeJournal` and `anchorFileName`. The host keeps a small canonical-JSON file outside the journal's directory with the digest of the exact journal bytes, the entry count, a chain over each entry without its payload and a generation counter; the anchored writer refuses a journal that is not an extension of the anchored one (`NOT_EXTENSION`). Its directory guard follows physical parent identities and uses the same resolved journal path as I/O. State hashes must be strings; malformed hash values are refused with `ANCHOR_FORMAT`. The anchor addition adds no runtime dependency or file-format change, preserves journal bytes and the behavior of `reopen` and `nisi validate`, and uses the store with the read fixes described above. `nisi validate` does not read an anchor. It does not protect against an attacker who can also write the anchor, and it authenticates no writer (R2 is not started). The rename retry for Windows is tested with an injected `EPERM`; nothing was run on Windows or on hardware. `docs/run-journal.md` and `SECURITY.md` say what an unanchored and an anchored read do and do not detect.
- Docs: `docs/design/journal-anchor.md` is the design for review item R1. It records that the footer `lastHash` alone cannot show growth on v1, because a watermark change or a retirement changes every later hash. Its recommended design is the one implemented above.
- `readSerializedJournal` reads from one descriptor and refuses a file larger than `maxBytes` (default 64 MiB, `FILE_TOO_LARGE`), a final-component symlink (`SYMLINK`), a directory, FIFO or other non-regular file (`NOT_A_FILE`) and a file that grows during the read (`FILE_CHANGED`), with the same reasons as `nisi validate`. Before, it read the whole file by path, followed symlinks and could wait on a FIFO. Ordinary reads through Node's `fs` within the limit are unchanged. When a wrapped `fs` provides all descriptor methods, its `readFileSync` override is bypassed; reads through an `fs` that has only `readFileSync` are unchanged and checked against `maxBytes` only when it is passed. A journal larger than 64 MiB needs `maxBytes` and can still exceed runtime allocation or string limits. This is review item R5.
- `nisi validate` opens each file with `O_NONBLOCK` as well as `O_NOFOLLOW` where the platform has them. A journal or workflow report replaced by a FIFO between the `lstat` check and the open made the open wait for a writer, so `validate` could hang. It now fails at once with `NOT_A_FILE`. Windows still opens with `'r'`. Regular files read as before.
- The built-in Jev client reports a response body that stalls past `timeoutMs` as `JEV_TIMEOUT`. It reported `JEV_RESPONSE_INVALID` before, because the read cancelled at the deadline ended as if the body were complete and the truncated text failed to parse.
- `npm run check:cli-package` runs on npm 12. It read `npm pack --json` as an array, and npm 12 prints an object keyed by package name, so the check failed before packing anything; it now accepts both shapes and fails with a clear message on any other. npm 12 also echoes the `npm exec` command line as a notice on stderr, so the check runs the installed CLI with `--loglevel=warn` and still asserts that `nisi` does not echo its arguments. This does not change the package.
- `examples/workflow.mjs`, `examples/local-model-workflow.mjs`, `benchmarks/harder/run.mjs` and the four `benchmarks/value/` runners now run when started through a symlinked path, such as a symlinked checkout, `npm link`, or `node_modules/nisi` after `npm install <dir>`. Each compared Node's real path of the module with the unresolved `argv[1]`, so through a symlink it printed nothing and exited 0. They now compare the real paths of both, as `bin/nisi.mjs` already did.
- The editable README centralizes backup/save/recovery transitions and clears stale backup warnings after successful writes, including timer backups, without changing stored manuscript data or save messages.
- **Compatibility:** `planWithJev` and `createJevReviewer` no longer call TypeSafe because `TYPESAFE_API_KEY` is set. Pass `judge: 'typesafe'` or a `judge` function. The harder-task runner no longer calls TypeSafe for `--plan` or `--jev-review` unless you pass `--judge typesafe`, `judge: 'typesafe'` to `runHarder`, or a `--judge` module. With only the variable set, the advisor prints one stderr line and fails with `JEV_JUDGE_REQUIRED`; when Jev planning or review is requested, the runner prints the notice and fails with `HARDER_JUDGE_REQUIRED` before creating the output file. In v0.3.1, invoking the advisor planning or review used the environment fallback; the released harder-task runner required a judge module. A `judge` value other than a function or `'typesafe'` is `JEV_JUDGE_INVALID`. The notice does not include the key.
- A journal written before v0.2.1 can fail reopen because a pruned row kept its old fingerprint after the payload was cleared. If that is the only problem and the hash chain is intact, `reopen` still returns `INVALID` and authorizes nothing, and the reason is `LEGACY_UNRETAINED_FINGERPRINT` instead of `RECORD`. `nisi validate` reports that reason. Any other damage, including a fingerprint mismatch on a retained row, stays `RECORD` or `INVALID_JOURNAL`. The old file is not repaired. Run the work again with v0.2.1 or later.
- `timeoutMs` passed to `planWithJev` or `createJevReviewer` is forwarded to the built-in Jev client when `judge` is `'typesafe'` (1 s to 24 h, default 60 s). A `judge` function is unchanged. The harder-task runner accepts `--jev-timeout-ms` with `--judge typesafe` and records it when that client is used. `--timeout-ms` remains the model-call timeout.
- The built-in Jev client uses Node's `https` module by default. `timeoutMs` may be from 1 s to 24 h (default 60 s). v0.3.1 used global `fetch` and refused a timeout above 300 s with `JEV_TIMEOUT_INVALID`; `fetch` also gave up after 300 s with no response headers. A `fetch` passed to `createJevJudge`, `planWithJev` or `createJevReviewer` is unchanged and keeps that limit. The endpoint, request JSON, size limits and error codes are unchanged.
- A test reads `README.md`, `docs/benchmarks.md`, and `docs/local-models.md`. A table whose header contains accuracy, tokens/s, solved, or AUC must say `single run`, `runs:`, or `n =` in that section. Those three files have no such table missing the note. This does not change the package.
- `benchmarks/harder/run.mjs` uses the built-in Jev client for `--plan` and `--jev-review` when `--judge typesafe` is passed. A `--judge` module still wins. With neither, the run stops before creating the output file and sends nothing; a set `TYPESAFE_API_KEY` prints one line and does not change that. Finished and partial output files record the settings needed to read the run back: token cap, timeout, reasoning effort, plan and review flags, task-set id, arms, repair budget, deadline, judge source (`builtin`, `module` or `function`), endpoint, package version and runtime. The API key and the judge module path are not written. The 2026-11-07 files in `benchmarks/harder/results/` still come from the older private harness and do not contain the token cap or timeout.
- Docs: a 10 November 2026 Mac check of the harder-task re-measure is recorded as `NOT_RUN` in `docs/reviews/2026-11-10-live-model-remeasure.md`. Four LM Studio chat models were already on disk, but no unauthenticated loopback chat-completions endpoint that Nisi can call was listening, and a new load was not started. The two scratch journals from a revocation check and the one-PC Windows note were not repeated.
- `nisi validate` reads each journal and workflow report from one open descriptor, opened with `O_NOFOLLOW` where the platform has it (Windows opens with `'r'`). The size limit is checked against that descriptor's `fstat`, and at most one byte past that size is read. A file over the limit when it is opened fails with `FILE_TOO_LARGE` even if the earlier `lstat` saw it within the limit; v0.3.1 then read the file by path in full and could report `PASS`. A file that grows during the read fails with the new reason `FILE_CHANGED`. Where `O_NOFOLLOW` exists, a file replaced by a symlink after the `lstat` check fails with `SYMLINK`.
- Docs: `docs/run-journal.md` and `SECURITY.md` say that a journal cut off before a valid footer is refused, but one shortened to an earlier entry with a footer rebuilt from values already in the file, or an older complete copy, reopens as `COMPLETE`, reads as `verified: true` and passes `nisi validate`. A test pins that limit. The behaviour is unchanged. See `docs/reviews/2026-11-14-journal-auth-review.md` (F3, R1, R3).
- `reopen(serialized, expectations)` accepts an optional `{projectId, redactPaths, maxNow}`. A header whose `projectId` differs, whose `redactPaths` is not the same set, or whose `now` is past `maxNow` is refused before any record is read: status `INVALID`, no journal, `authorizing: false`, reason `PROJECT_MISMATCH`, `REDACTION_MISMATCH` or `CLOCK_AHEAD`. A malformed expectations object throws `EXPECTATIONS`. Calls with one argument are unchanged. This closes review findings F4 and F5 for hosts that pass expectations. It does not authenticate the journal.

## 0.3.1

Prepared 9 November 2026 from the six commits after tag `v0.3.0` (#26–#31) plus
the release-prep fixes below. Tagged `v0.3.1` and published as a GitHub Release
with `nisi-0.3.1.tgz` on 9 November 2026. Not published to the npm registry. **Compatibility:** `planWithJev` and
`createJevReviewer` send the task state to TypeSafe when no `judge` is passed
and `TYPESAFE_API_KEY` is set. v0.3.0 threw `JEV_JUDGE_REQUIRED` and sent
nothing in that case. The local-chat default transport is Node's `http` module
instead of global `fetch`; a caller-supplied `fetch` is unchanged, and the
request JSON is unchanged. The package archive is 21 files. Relative to the
v0.3.0 archive (19 files) it adds `adapters/jev-client.mjs` and
`history/validate-data.mjs`.

- Add `nisi/adapters/jev-client`, a built-in client for TypeSafe's hosted Jev.
  `planWithJev` and `createJevReviewer` use it when no `judge` is passed and
  `TYPESAFE_API_KEY` is set. `createJevJudge({ apiKey, model, timeoutMs })` is
  exported. The endpoint is fixed, redirects are errors, the request and
  response are bounded to 1 MiB, the call times out (60 s by default, 1 to 300 s),
  and neither the key nor the response body appears in an error. Client codes:
  `JEV_API_KEY_REQUIRED`, `JEV_API_KEY_INVALID`, `JEV_MODEL_INVALID`,
  `JEV_TIMEOUT_INVALID`, `JEV_REQUEST_INVALID`, `JEV_REQUEST_TOO_LARGE`,
  `JEV_AUTH_FAILED`, `JEV_RATE_LIMITED`, `JEV_HTTP_ERROR`, `JEV_TIMEOUT`,
  `JEV_RESPONSE_TOO_LARGE`, `JEV_RESPONSE_INVALID`, `JEV_UNAVAILABLE`. A custom
  `judge` still wins over the environment variable.
- Add `benchmarks/harder` task set v2: 42 tasks in six categories. Every answer
  is computed by a generator in `v2/generators/`. Regenerating `tasks-v2.json`
  with `make_tasks_v2.py` reproduced the pinned sha256
  `63007882ea7bb02195abdf6b5eb8c1a09e87829ce26391fd4c4d2cde70350f5c`. Some
  generators cross-check with a second implementation in the same file. This
  repository does not contain a separate solver that re-read only the prompts.
  Run v2 with `--tasks v2`. The default stays the 16-task v1 set. For the one
  v2 answer that has at most two distinct values, repair feedback reports the
  count of wrong elements and not their positions.
- Fix: a local-chat `timeoutMs` longer than 300 s now takes effect. Node's
  global `fetch` ends a request that has received no response headers for 300 s,
  and these requests are not streamed, so a slow model failed at five minutes
  as `LOCAL_CHAT_UNAVAILABLE`. The default transport is loopback `http` only,
  with no redirects, and a non-2xx status is refused. The Jev client still uses
  `fetch`, so its timeout stays within 1 to 300 s.
- Fix: an interrupted harder-task run wrote the v1 dataset hash into the
  partial file for every task set. The partial file now records the hash of
  the task set that was loaded.
- Add `nisi validate --journal FILE` and `nisi validate --data-dir DIR`
  (`NISI_JOURNAL` or `NISI_DATA_DIR` when the flag is omitted). The command
  reopens run journals and checks the shape of workflow reports. It prints a
  PASS/FAIL summary and does not print payloads. `scripts/validate-real-data.sh`
  is the source-checkout wrapper. `fixtures/sample-data/` is a synthetic smoke
  fixture, not working data, and is checked out with LF line endings so Windows
  does not turn the journal into a non-canonical file.
- Docs: the README is a short landing page. The run journal moved to
  `docs/run-journal.md`, benchmarks to `docs/benchmarks.md`, install steps to
  `docs/install.md`. v0.3.0 doc corrections (#26, #27) keep the Jev timing
  claim limited to what the single runs showed, and record the Windows check
  of tag `v0.3.0` on one PC in `docs/verification-v0.3-windows.md`. That check
  was not repeated for v0.3.1.
- Tests remove the temporary folders they create. `npm run check` had left
  about 96 `consent-*`, `afm-content-*` and `afm-stub-*` folders per run.

## 0.3.0

Adds optional Jev pre- and post-analysis, a reasoning-effort option for local
chat models, and the harder-task benchmark. Nothing existing changes: requests
that do not set `reasoningEffort` are byte-identical to v0.2.1, and the new
module is only loaded if you import it. **Compatibility:** the package archive
gains one file, `adapters/jev-advisor.mjs` (19 files; the new import path is
`nisi/adapters/jev-advisor`).

- Add `nisi/adapters/jev-advisor`, optional Jev (TypeSafe System One)
  pre- and post-analysis. `planWithJev(task, { judge })` asks Jev whether a task
  needs the model to reason and maps the answer to local-chat settings
  (`direct`: `reasoningEffort: 'none'`, 1,024 tokens; `reason`: 4,096 tokens).
  `createJevReviewer({ id, judge })` is a reviewer that records Jev's
  probability that the candidate meets every criterion. It is advisory unless
  created with `gate: true`, but it counts as one of the task's required
  reviewers and, if `judge` fails or returns an invalid answer, reports
  `UNAVAILABLE`, which blocks the run (`REVIEW_UNAVAILABLE`). Nisi never calls Jev itself: the host supplies
  `judge`, which sends the task (and, for the reviewer, the candidate's files)
  to Jev's hosted service, and every typed answer is validated.

- Add a `reasoningEffort` option to the local-chat adapters (`none`, `minimal`,
  `low`, `medium`, `high`), sent as `reasoning_effort`. With a reasoning model,
  `none` stops hidden thinking from spending the output budget, which otherwise
  ends calls with `LOCAL_CHAT_FINISH_REFUSED`. Without the option, requests are
  byte-identical to before. Invalid values are refused with
  `LOCAL_CHAT_REASONING_EFFORT_INVALID`. `runPilot()` in `benchmarks/value/live-pilot.mjs` accepts the same option; the
  pilot's command line has no flag for it.

- Add `benchmarks/harder/`, the opt-in benchmark behind the Jev and
  reasoning figures: 16 frozen tasks whose answers `make_tasks.py` computes,
  a one-shot arm and a Nisi arm, and flags for the token cap, timeout, reasoning
  effort, shape-only tests and a host-supplied Jev judge module. Its defaults
  match the adapter's (4,096 tokens, 120 s).

## 0.2.1

Fixes found by review of v0.2.0. Runtime behavior changes only for inputs that
were mishandled. **Compatibility:** an `fs` passed to `writeSerializedJournal`
must now provide `lstatSync`; older pruned journal rows whose fingerprints cannot
be recomputed are rejected on reopen; some refusal codes are more specific (see
below). Running `nisi` with no arguments now prints help and exits 0 (it was a
usage error with exit 2).

- Resolve content-consent paths the way the operating system opens them. On
  POSIX, Node's JavaScript `realpath` removed `link/..` before following
  `link`, so `root/link/../ok.json` was admitted as `root/ok.json` even when
  the system would open a file outside the scope. POSIX now uses the system
  realpath; Windows, which removes `..` from the path text itself, is
  unchanged.

- Refuse a journal-store write whose destination is a symlink, with `SYMLINK`.
  The previous-hash check read the link's target, but the rename replaced the
  link itself, so the store reported `WRITTEN` while the target kept its old
  bytes. The check runs before the temp file is written and again just before
  the rename. **Compatibility:** an injected `fs` must now provide `lstatSync`;
  one without it is refused with `INVALID_INPUT`.

- Bound workflow snapshots and journal entry copies to 1,000,000 copied values.
  An object reached by two paths is copied and hashed once per path, so a
  shared chain 20 levels deep took about a second to snapshot, each extra level
  roughly doubled that, and about 23 levels exhausted the heap and crashed Node,
  all before any schema check.
  Workflow snapshots refuse with `INPUT_SIZE_LIMIT`; journal entries with
  `ENTRY`. Journal entry copies also stop after 64 Mi UTF-16 code units of
  copied strings, since one large string reached by many paths is scanned and
  serialized once per path. Workflow snapshots also refuse typed arrays,
  Buffers, String objects and other non-plain objects before listing their
  properties, instead of enumerating one property per element first. Such
  objects always refused; one carrying a symbol key or accessor now reports
  `INPUT_OBJECT_INVALID` instead of `INPUT_PROPERTY_INVALID`.

- Read the reviewer list and its length once, then copy exactly the required
  number of reviewers. A getter or Proxy could pass the count check and then
  hand the engine an empty list, so a run reported `COMPLETED` with no review.
  A list with a hole is now refused with `REVIEWER_IDENTITY_INVALID` instead of
  throwing a `TypeError` out of `runWorkflow`.

- Add `storeTimeoutMs` (default 1000 ms) for one required terminal report-storage
  attempt after workflow timeout or cancellation, using an independent signal
  and preserving the clock watermark and original `workflowOutcome`.

- Validate every journal fingerprint, including pruned rows. Pruning now hashes
  the stored null-payload projection; re-appending discarded original content
  conflicts. Older pruned records with unreconstructable fingerprints are rejected.
- Ignore absent redaction paths, reject duplicate retry target/attempt pairs,
  cap total history at 10,000 records, bound entry nesting to 64 levels, scan
  only retained rows during pruning, and add time-aware `serialize(now)`.
- Refuse consent clock regression after any valid observation, make observed
  expiry terminal, and refuse files with multiple hard links.
- Accept revalidated normalized candidates at workflow boundaries. Treat demo
  source as data, remove CLI demo reports after verification, expose allowlisted
  local-model failure diagnostics, and tighten response-schema string constraints for notes, summaries and finding
  fields (this changes the request body and its hash).
- Correct journal authentication, redaction, recovery, storage-order and clock
  wording; document report-store deadline limits and the source-only Swift helper.
  Earlier main-only redaction/liveness wording corrections are included here;
  no released archive, history or tag is changed by this source update.
- Copy local-chat binding identity before the response is awaited, so a receipt
  and its returned evidence keep the candidate that call sent when the payload
  changes in flight.
- Add source-checkout workflow-control, mocked-interface, and inert-overhead
  benchmarks, plus a 12-task exploratory pilot against one configured local
  Gemma chat endpoint. Retain raw pilot candidates, reports, and request
  receipts so the exact-match results can be rescored.
- Add GitHub-readable benchmark graphs and a study plan that separates this
  single local integration from untested providers and production outcomes.
  The benchmarks are source-checkout tools and are not in the package archive;
  the package file allowlist is unchanged from v0.2.0.

## 0.2.0

- Add an installable `nisi` command for help, version, a fixed deterministic
  workflow demonstration, and an opt-in fixed local-model JSON demonstration.
  The CLI does not apply changes to a repository or execute model-generated code.
- Retain the public workflow and local-chat APIs. Add the run journal and journal
  store introduced in the release candidates, including rc.2's retained-entry
  fingerprint check during reopen.
- Distribute source and an npm-format archive through the GitHub release. No
  npm registry publication or native application is included.

## 0.2.0-rc.2

- Reject a retained run-journal entry on reopen when its recorded fingerprint
  differs from the validated, redacted entry. This prevents a crafted, rehashed
  journal from reversing duplicate and conflict classification for that ID.

## 0.2.0-rc.1

- Add the append-only run journal with entry validation, configured payload
  redaction, expiry/revocation handling, canonical serialization and verified
  reopen reporting.
- Add a journal store that validates serialized data and uses a same-directory
  temporary file, synchronization, read-back and rename; commit and durability
  are reported separately. On Windows, request directory synchronization through
  a write-access handle; an unsuccessful sync still reports non-durable.
- Retain Nisi v0.1 workflow and local-chat APIs as the existing package
  compatibility surface.
- Limit package exports to declared runtime modules. Undocumented deep imports
  of package internals that resolved through the previous wildcard may stop
  resolving; no recovery worker is shipped.
- Restrict GitHub Actions workflow token permissions to repository contents
  read-only and pin checkout/setup-node to reviewed commit SHAs.

See [the v0.2 verification record](docs/verification-v0.2.md) for the narrow
verification scope and its limits. This release candidate does not claim full
platform support, live provider behavior, performance gains, or production
readiness.
