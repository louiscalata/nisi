# Failure policy

Nisi uses outcome codes as a deliberate, bounded exception to the rule of
failing loudly. The workflow returns a frozen report for defined stopping
conditions so the caller can see which work ran, why it stopped, and whether
storage was acknowledged. The host decides whether to apply a candidate.
See [workflow/engine.mjs](../workflow/engine.mjs).

## Workflow results

The engine records the result below in `workflowOutcome`. Report storage can
change the final `outcome`.

| Outcome | When the workflow returns it |
|---|---|
| `COMPLETED` | Authorization, static checks, tests and every required review passed for the current candidate. The deadline and cancellation guard also passed. |
| `FAILED` | A check, test or review returned a valid `FAIL` in review mode or with a zero repair budget, or the repair callback returned a valid `FAIL`. |
| `BLOCKED` | Setup was refused, authorization did not pass, a required stage was unavailable or did not run, or the candidate or evidence failed validation. An adapter exception also blocks the run. |
| `CANCELLED` | The active invocation observed cancellation. |
| `TIMED_OUT` | The run deadline expired. |
| `REPAIR_LIMIT` | A check, test or review still failed after the workflow used its positive repair budget. |
| `NO_PROGRESS` | Repair reported `NO_CHANGE` or returned a candidate fingerprint already seen in this run. |

A setup refusal returns `BLOCKED` with no run ID. A thrown or rejected stage
callback normally yields `BLOCKED` with `ADAPTER_EXCEPTION`. An observed
cancellation, deadline or clock failure takes precedence. The engine omits the
callback's exception message. A reviewer that returns a valid `UNAVAILABLE`
result, as the Jev reviewer does after a failed judge call or invalid answer,
yields `BLOCKED` with reason code `REVIEW_UNAVAILABLE`.
See [workflow/contracts.mjs](../workflow/contracts.mjs),
[workflow/engine.mjs](../workflow/engine.mjs),
[adapters/jev-advisor.mjs](../adapters/jev-advisor.mjs) and
[Local models and Jev](local-models.md).

## Storage, consent and integrity

- **Workflow report storage.** A store may acknowledge the preliminary report
  with `PASS` only when it can vouch for the supplied binding, outcome and digest.
  Without a valid `PASS` acknowledgement, `reportStored` stays false. A missing
  required store blocks setup. An attempted required store that fails ordinarily
  makes the final outcome `BLOCKED`. For an optional store, ordinary failures leave
  the workflow outcome in place and record the storage code. Cancellation or
  deadline expiry during a storage attempt can set the final outcome to
  `CANCELLED` or `TIMED_OUT`. If the separate deadline for required terminal
  report storage expires, `outcome` becomes `TIMED_OUT` and both `code` and
  `reportStoreCode` are `DEADLINE_EXCEEDED`. `workflowOutcome` retains the original
  result. After cancellation, `workflowOutcome` remains `CANCELLED` and `code`
  changes from `ABORTED`. The host must check the acknowledgement when it depends
  on storage.
  See [workflow/engine.mjs](../workflow/engine.mjs) and
  [Run report and storage](workflow-api.md#run-report-and-storage).
- **File access consent.** The grant is held in memory. Malformed declarations,
  expired or revoked grants, bad clock samples, unreadable or out-of-scope files,
  and changes detected during a file read are coded refusals. The factory handles
  canonicalizer input errors as refusals and lets other exceptions from
  canonicalization and consent hashing propagate. A host that persists
  declarations must stop if it cannot establish their integrity and require a
  successful admission before using the bytes.
  See [gate/content-consent.mjs](../gate/content-consent.mjs).
- **Journal and anchor verification.** `reopen` reports `INVALID` or
  `INCOMPLETE` for invalid or truncated serialized data. A recovered prefix
  is sealed and its `serialize()` throws `SEALED`. A read of a corrupt journal
  returns `REFUSED` with `INVALID_JOURNAL` or the distinct
  `LEGACY_UNRETAINED_FINGERPRINT` reason. A write refuses to replace a corrupt
  destination with `EXISTING_INVALID`. Anchor verification returns a failed
  verdict for an invalid anchor or journal. Only `OK` and `OK_PENDING` verify.
  Treat these integrity failures as hard stops for trusted use, and preserve the
  bytes for diagnosis.
  See [history/run-journal-v1.mjs](../history/run-journal-v1.mjs),
  [history/run-journal-store-v1.mjs](../history/run-journal-store-v1.mjs) and
  [history/run-journal-anchor-v1.mjs](../history/run-journal-anchor-v1.mjs).
- **Journal writes.** A store can refuse a write after rename if destination
  read-back fails. Check `committed` before retrying, and require
  `durable: true` when acknowledging durable storage. A failed sync can leave a
  write committed with `durable: false`.
  See [history/run-journal-store-v1.mjs](../history/run-journal-store-v1.mjs) and
  [Run journal and store](run-journal.md).
- **Validation.** `validateData` reports a failed file check for a refused journal
  or a recognizable workflow report with invalid shape or inconsistent outcomes.
  Other JSON may be skipped. A valid report can record a failed workflow. The
  `nisi validate` command exits nonzero when validation fails.
  See [history/validate-data.mjs](../history/validate-data.mjs) and
  [bin/nisi.mjs](../bin/nisi.mjs).

## Exceptions

Programmer errors and internal invariant failures outside the defined reporting
boundaries should propagate. Explicit contract validation in
`createTaskSpecification` and `createCandidate` throws `WorkflowInputError` when
it rejects input. Exceptions raised before validation propagate directly. For
example, `createCandidate(validCandidate, null)` throws a native `TypeError`
during argument destructuring. `runWorkflow` handles intake and adapter errors,
while errors outside those guards can reject the call, for example during final
report freezing. Keep callback diagnostics on the host side because a programmer
error thrown by a callback still goes through the adapter boundary.
See [workflow/contracts.mjs](../workflow/contracts.mjs) and
[workflow/engine.mjs](../workflow/engine.mjs).

The journal factory throws `CONFIG` for malformed configuration. Journal
methods throw `ENTRY` for malformed entries or `TIME` for invalid time.
`reopen` throws `EXPECTATIONS` for malformed expectations. `describeJournal` throws
`INVALID_JOURNAL` if the argument fails its initial check for a well-formed
string ending in a line feed. For a string that passes that check,
`describeJournal` throws `JOURNAL_NOT_COMPLETE` if `reopen` returns any status
other than `COMPLETE`, including `INVALID` for `"not a journal\n"`.
The anchored read and write APIs expose refusal statuses, so a host that
requires verified history must surface a failed verification and stop dependent
work.
See [history/run-journal-v1.mjs](../history/run-journal-v1.mjs) and
[history/run-journal-anchor-v1.mjs](../history/run-journal-anchor-v1.mjs).
