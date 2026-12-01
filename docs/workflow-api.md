# Workflow API

Nisi is a Node.js ES module library. After [vendoring a GitHub release](consuming.md),
import the workflow API from the consumer's repository root.

```js
import { runWorkflow, createCandidate, createTaskSpecification } from './vendor/nisi/package/workflow/engine.mjs';
```

Adjust the path relative to your importing module. In a Nisi source checkout, the
module is at `./workflow/engine.mjs`, and `npm run example:workflow` runs a complete example.
See [Install and use](install.md) for installation.

The orchestrator is `runWorkflow`. It runs one task through the stages and returns the report; see the [Architecture glossary](architecture.md#glossary).

## Calling the workflow

Start from the complete [workflow example](../examples/workflow.mjs) and replace
its fixed task and callbacks with your own. A task defines allowed file names,
acceptance criteria, a deadline, a repair budget and the required reviewer count.
`task` and the callbacks are supplied by your application. The full call shape is under [Host adapters](#host-adapters).

Your application decides whether to apply the candidate's file contents; see
[Architecture](architecture.md#evidence-and-trust). For report storage, including
`requireReportStore` and `storeTimeoutMs`, see [Run report and storage](#run-report-and-storage).

## Task specification

```js
const task = {
  taskId: 'project.change',
  mode: 'edit', // 'edit' or 'review'
  language: 'javascript',
  allowedFiles: ['src/example.mjs', 'tests/example.test.mjs'],
  protectedFiles: ['tests/example.test.mjs'],
  protectedSnapshots: { 'tests/example.test.mjs': 'EXPECTED_SHA256_OF_TEST_SOURCE' },
  acceptanceCriteria: ['The result satisfies the fixed project requirement.'],
  policy: {
    repairBudget: 1,
    totalDeadlineMs: 60_000,
    requiredReviewers: 1,
    requireReportStore: false,
  },
};
```

Replace the illustrative digest with the actual 64-character SHA-256 of the
protected UTF-8 source. A task has exactly these fields. IDs use lowercase
letters, digits, dots, underscores and hyphens, starting with a letter, at most
96 characters. The policy permits 0–100 repairs, a deadline of 1–86,400,000 ms,
and 1–16 reviewers. Language is a nonblank string of at most 64 characters.
There must be 1–128 nonblank acceptance criteria, each at most 2,048 characters.

`allowedFiles` contains 1–1,024 unique relative snapshot names. Paths use `/`;
absolute paths, drive prefixes, backslashes, NUL, empty path components and
`.`/`..` components are refused. Protected paths must be in that allowlist and
each must have a matching digest entry. Paths are case-sensitive logical names.
The host must resolve them under its project root using its platform's rules.
They do not grant filesystem access or prevent another process writing files.

The task and candidate are copied and frozen. Accessor properties, symbol
properties, cycles and non-data objects are refused. Snapshots also refuse
nesting deeper than 64 levels (`INPUT_DEPTH_LIMIT`) and more than 1,000,000
copied values (`INPUT_SIZE_LIMIT`), counting an object reached by several paths
once per path. A candidate has 1–256 files, and each path is at most 512
characters. Findings lists hold at most 256 entries, and a finding's message at
most 2,048 characters. The complete normalized
task is hashed under `nisi/workflow-task/v1`. Criteria, scope and policy are
therefore part of the evidence identity.

## Candidate

```js
const candidate = { files: [
  { path: 'src/example.mjs', content: 'export const answer = 42;\n' },
] };
```

This is a nonempty **changed-file snapshot**, not a patch or full checkout.
Every file has exactly `path` and `content`; duplicate names are refused. A
candidate has at most 256 files, each at most 1,048,576 UTF-16 code units, and at
most 8 MiB of UTF-8 content in total. Omitted files mean unchanged. File deletion,
binary content and filesystem application are outside this representation.

`createCandidate(candidate, { authorId })` adds frozen metadata and a
`fingerprint`: SHA-256 of the versioned, sorted path/content snapshot. Author
metadata is excluded so repeated content can be detected as no progress. A
protected file included in a candidate must retain its original source digest.

Workflow candidate boundaries accept either the raw `{ files }` form or the
normalized `{ schemaVersion, authorId, files, fingerprint }` form returned by
`createCandidate` or a previous report. Normalized inputs are copied and
revalidated: schema version and author identity must match, and the fingerprint
is recomputed from the files. In review mode pass the same `candidateAuthorId`.
The factory itself continues to take only the raw `{ files }` form.

## Host adapters

```js
const report = await runWorkflow(task, {
  adapters: {
    authorizeContext: { authorize },
    author: { id: 'author.primary', draft, repair },
    staticChecks: { check },
    tests: { run },
    reviewers: [{ id: 'reviewer.primary', review }],
  },
  signal: abortController.signal, // optional
  reportStore: { store },        // optional unless policy requires it
  storeTimeoutMs: 1000,          // optional budget for required terminal storage
});
```

Callbacks are provided by the application. Methods and IDs are captured once,
and the reviewer plan is fixed before execution. There must be exactly the
configured number of reviewers, with unique IDs distinct from the author ID.
This checks declared separation; the host decides what independent review means
and prevents an author from controlling its reviewers or acceptance tools.

Review mode additionally supplies `candidate` and `candidateAuthorId` in options.
It does not require an author adapter and never calls draft or repair. It still
authorizes the task, checks, tests and reviews. It does not make host callbacks
or the filesystem read-only.

Each stage receives frozen `task`, `candidate`, `acceptanceCriteria`, `binding`
and an `AbortSignal`. Draft has `candidate: null`. Tests also receive the static
check result. Reviewers receive `checks`, `tests`, and `reviewerId`. Repair
also receives `stages`, the frozen stage records bound to the attempt just
finished: on the first repair these include intake, authorization and the draft;
later repairs receive the previous repair record plus that attempt's checks,
tests and reviews (only those that ran). The orchestrator performs no
file reads, process launches, model requests, candidate writes or publication.

## Evidence schemas

Every evidence record starts with the supplied binding:

```js
{
  schemaVersion: 1,
  runId,                // fresh UUID for this invocation
  taskFingerprint,      // complete normalized task
  attempt,              // zero for initial work; increments for each repair call
  candidateFingerprint, // null before drafting; exact candidate otherwise
}
```

Callbacks return data, not authority to bypass stages. Except for draft, repair
and storage, results have exactly `{ status, evidence }`. Status is `PASS`,
`FAIL`, `NOT_RUN`, or `UNAVAILABLE`. Required fields added to the binding are:

| Stage | Additional evidence fields |
|---|---|
| Authorization | `reason` |
| Static checks | `findings`, `reason` |
| Tests | `assertionsExecuted`, `assertionsPassed`, `failures`, `reason` |
| Review | `reviewerId`, `findings`, `summary`, `reason` |

Findings and failures are arrays of exactly `{ code, message }`, with nonblank
strings. PASS uses an empty reason and empty findings/failures. FAIL requires a
reason and at least one finding/failure. NOT_RUN and UNAVAILABLE require a reason
and no findings. A review always includes a nonblank summary.

Tests additionally enforce these invariants:

| Status | Assertion evidence |
|---|---|
| PASS | Positive safe-integer executed count; passed equals executed; no failures |
| FAIL | Positive executed count; 0 ≤ passed < executed; at least one failure |
| NOT_RUN / UNAVAILABLE | Both counts zero; no failures |

Draft returns exactly `{ candidate, evidence }`, with the binding's candidate
fingerprint replaced by the new candidate fingerprint and a nonblank `note`.
Repair returns exactly `{ status, candidate, evidence }`. Its statuses are
`REPAIRED`, `NO_CHANGE`, `FAIL`, `NOT_RUN`, `UNAVAILABLE`. REPAIRED supplies a new
candidate; all other statuses supply `candidate: null`. Repair evidence includes
`baseCandidateFingerprint` and a nonblank `note`; its candidate fingerprint is
the returned candidate's fingerprint for REPAIRED, otherwise the base fingerprint.

Unknown fields, mismatched run/task/attempt/candidate bindings, malformed records
and contradictory counts block completion. Thrown adapter exceptions become
`ADAPTER_EXCEPTION`; raw exception messages are not copied into the report.
Specific provider failures can be retained separately by an adapter's receipts.

This validates what adapters **report**. It cannot prove that they really ran
their assertions or models, performed independent review, or reported honestly.

## Outcomes, deadlines and repairs

See the [failure policy](failure-policy.md) for the distinction between reports,
exceptions and storage or integrity refusals.

| Outcome | Meaning |
|---|---|
| COMPLETED | All configured required stages supplied valid PASS evidence |
| FAILED | A check, test or review failed with no permitted repair, or repair reported FAIL |
| BLOCKED | Invalid configuration, missing/unavailable/malformed required work (including authorization returning `FAIL`, `NOT_RUN` or `UNAVAILABLE`: a refused authorization is never `FAILED` or repairable) or a required storage failure |
| CANCELLED | External cancellation was observed |
| TIMED_OUT | The workflow total deadline or the required terminal storage deadline expired |
| REPAIR_LIMIT | The configured repair attempts were used and a required stage still failed |
| NO_PROGRESS | The author reported no change or returned any candidate already seen in this run |

Static failures skip tests and review until a successful repair. Test failures
skip review. Reviewer failures stop further reviews for that attempt. A repair
starts fresh static checks, tests and reviews for its candidate. Valid repair
responses, including no-change and failures, remain in the report.

The default clock is monotonic. A custom `clock()` is for testing and must return
nonnegative, nondecreasing safe-integer milliseconds. Clock exceptions,
regression and unsafe deadline arithmetic block the run. A total deadline is
checked before calls and after settlement; asynchronous work is raced against a
timer. Late results are ignored. JavaScript synchronous work cannot be preempted;
the orchestrator rejects its late result after control returns. Host adapters must
cooperate with cancellation and clean up their own processes and requests.

## Run report and storage

The frozen report includes task/run identity, mode, final candidate, stage
records, repair-attempt count, `outcome`, `code`, `workflowOutcome`, and storage
fields. A setup refusal after a valid task retains task identity; invalid tasks
have null identity. Setup refusals do not invoke adapters or the store.

An optional `store({ report, reportSha256, binding, signal })` receives the frozen
**preliminary** report. The digest uses `nisi/run-report/v1` and the orchestrator's
[stable workflow serialization](#stable-workflow-serialization).
The store returns exactly the following fields.

```js
{ status: 'PASS', evidence: { ...binding, outcome: report.outcome, reportSha256 } }
```

Other allowed statuses are FAIL, NOT_RUN and UNAVAILABLE with the same fields.
An exact PASS acknowledgement sets `reportStored: true`, `storedReportSha256`
and `reportStoreEvidence`. These refer to the preliminary report, not the final
report that adds the storage result. The orchestrator trusts that acknowledgement;
it does not independently prove durability or retention. The example performs
an actual write, file sync and read-back digest check.

`workflowOutcome` preserves the outcome before storage. Ordinary optional-store
failures leave `outcome` unchanged and set `reportStoreCode`; an optional store
attempt that observes the caller's cancellation or the run deadline still changes
`outcome` to `CANCELLED` or `TIMED_OUT`. Required-store
failures make it BLOCKED, except that storage deadline expiry produces TIMED_OUT.
Storage using the caller's signal produces CANCELLED if caller cancellation is
observed. A missing required store blocks before any work.
When `requireReportStore: true` and the workflow has already reached TIMED_OUT or
CANCELLED, the orchestrator offers that terminal report to the store once, using a
fresh, non-aborted signal independent of the caller's signal; caller cancellation
during this attempt does not cancel storage. This includes
cancellation before the first adapter runs. Its separate deadline starts just
before the storage attempt, using the same host clock and preserving the run's
last accepted clock sample: a regression blocks storage before calling the store.
The `runWorkflow` option
`storeTimeoutMs` defaults to **1000 ms** and must be an integer from 1 through
86,400,000; invalid values cause a setup refusal with `STORE_TIMEOUT_INVALID`.
The extra budget can extend the call beyond `totalDeadlineMs`.

A valid PASS receipt preserves the terminal outcome and sets `reportStored` to
true. If this storage attempt expires, its signal is aborted, the final outcome
is TIMED_OUT and both `code` and `reportStoreCode` are `DEADLINE_EXCEEDED`.
`workflowOutcome` continues to identify the original outcome. Other required-store
failures make the final outcome BLOCKED. A timer cannot interrupt synchronous
JavaScript. Late results, including receipts copied after the deadline, are rejected.

For every other outcome, and whenever `requireReportStore` is false, storage
continues to use the run's remaining deadline and cancellation signal;
`storeTimeoutMs` does not change that behavior. An optional store is not invoked
when the host clock has reached the workflow deadline or the caller signal is
already aborted: `reportStored` remains false and `reportStoreCode` is
`DEADLINE_EXCEEDED` or `ABORTED`. If the wall timer expires while a custom clock
remains below the deadline, the optional store can still be invoked under the
existing clock guards. Setup refusals still never invoke the store.
COMPLETED is not a claim of universal correctness or permission to apply or ship.

## Stable workflow serialization

Use these imports from the consumer's repository root.

```js
import { stableStringify, cloneFreeze } from './vendor/nisi/package/workflow/contracts.mjs';
```

For acyclic data within the [workflow snapshot limits](#task-specification),
`stableStringify(value)` returns compact JSON before or after freezing. It
accepts null, booleans, strings, finite numbers, ordinary arrays with an own
data property at every index and no own properties beyond the indices and
`length`, and objects with `Object.prototype` or a null prototype whose own
properties are all enumerable, string-keyed data properties. It keeps array
elements in index order and sorts object keys by UTF-16 code units, including
keys that look like numbers. Values read back with `JSON.parse` can be
serialized directly when they fit this shape.

Use `cloneFreeze(value)` before serialization to apply the workflow's snapshot
checks and limits. It rejects holes, additional own array properties,
accessors and symbol properties. Direct serialization outside the data shape
above is unspecified. For example, a raw sparse array can produce text that
`JSON.parse` rejects.
