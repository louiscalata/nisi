# Component names and core design

Nisi is the product name; component names describe software responsibilities.
No universal standard mandates this vocabulary. Public APIs and compatibility notes:

| Component | Public module/API | Compatibility and design notes |
|---|---|---|
| Workflow Orchestrator | `workflow/engine.mjs`, `runWorkflow` | — |
| Task Specification and Candidate | `createTaskSpecification`, `createCandidate` | — |
| File Access Policy | `policy/file-access.mjs`, `createFileAccessPolicy` | `createContentConsent` and `gate/content-consent.mjs` retained |
| JSON Canonicalizer | `serialization/canonical-json-v1.mjs`, `canonicalizeJsonV1` | `canonicalizeJSONV1`, legacy path and restricted v1 profile retained |
| Apple Foundation Models Adapter | `adapters/apple-foundation-models.mjs`, `createAppleFoundationModelsAdapter` | `createAFMContentExecutor` and old import path retained |
| Local Chat Author / Reviewer | `adapters/local-chat.mjs`, `createLocalChatAuthorAdapter`, `createLocalChatReviewerAdapter` | Requires an explicit loopback destination (`destination: 'LOOPBACK_HTTP'`) |
| Jev Advisor (optional) | `adapters/jev-advisor.mjs`, `planWithJev`, `createJevReviewer`; built-in client `adapters/jev-client.mjs`, `createJevJudge` | Advisor in v0.3.0, client in v0.3.1; subpath imports `nisi/adapters/jev-advisor` and `nisi/adapters/jev-client` |
| Run Journal / Journal Store | `history/run-journal-v1.mjs`, `history/run-journal-store-v1.mjs` | Subpath imports `nisi/history/run-journal` and `nisi/history/run-journal-store` |
| Static Analysis Check | `tools/check-side-effects.mjs`, `npm run check:static` | `npm run check:structural` and original CLI retained |
| Native Model Bridge | `probes/afm-content-probe.swift` | Source path retained |
| Run Report / Report Store | Frozen engine result and injected `store` callback | The [sample store](../examples/workflow.mjs) writes the report, reads it back and verifies its hash |

The package root exports the workflow, policy, serialization and adapter APIs. The Jev advisor and client and the run journal and store are subpath-only imports (`nisi/adapters/jev-advisor`, `nisi/adapters/jev-client`, `nisi/history/run-journal`, `nisi/history/run-journal-store`), not root exports. The legacy canonicalizer and gate import paths remain available as explicit `exports` entries; paths not listed in `exports` do not resolve. Result codes and v1 consent/observation digest formulas are preserved; the execution-receipt digest has a separate versioned domain.

The prose name **Workflow Orchestrator** describes coordination. The public
`runWorkflow` function and `workflow/engine.mjs` path remain stable. For workflow,
pipeline, state, and adapter definitions, see [Architecture](architecture.md).

## Engine responsibilities

The sequential engine enforces task authorization, one captured author, fixed criteria, static checks, tests with positive assertion evidence, distinct reviewer IDs, bounded repair and no-progress detection. Static checks run before tests.

The engine coordinates host callbacks and returns candidate data. It cannot enforce one filesystem writer against other processes, prove a model's identity, or make arbitrary callbacks read-only. The host owns those boundaries. Its author and reviewer may be local-chat adapters, other trustworthy callbacks or a human-mediated integration. The Apple advisory adapter retains its separate Apple-only content contract.

## File and model boundaries

File admission checks the opened object and its before/after identity and metadata, reads with a hard byte ceiling, and refuses malformed item traps and clock failures. Stable trusted parent directories are required. The Apple adapter captures the item map, handles pre-abort, validates strict evidence and prompt identity, and retains task-bound execution evidence. Its binary directory must remain stable. Kind labels are not format detection; revocation stops future admission only.

The static checker covers direct syntactic patterns in the codec's marked region. It is not a general purity proof; aliases, computed calls and unrelated methods with matching names are outside its claimed precision. Passing tests are scoped evidence, not a security certification.

See [Workflow API](workflow-api.md), [File Policy](file-policy.md), [Apple Adapter](apple-foundation-models.md), and [Local Models](local-models.md) for runnable behavior and its limits. The canonical [roadmap](../roadmap.md) tracks work that remains.
