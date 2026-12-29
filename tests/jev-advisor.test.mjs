import test from 'node:test';
import assert from 'node:assert/strict';
import { planWithJev, createJevReviewer, DEFAULT_JEV_PLAN_POLICY } from '../adapters/jev-advisor.mjs';
import { createJevJudge } from '../adapters/jev-client.mjs';
import { runWorkflow, createCandidate } from '../workflow/engine.mjs';

// A set TYPESAFE_API_KEY must not select the hosted client. Clearing it also keeps a regression from sending this task.
const savedKey = process.env.TYPESAFE_API_KEY;
delete process.env.TYPESAFE_API_KEY;
test.after(() => { if (savedKey !== undefined) process.env.TYPESAFE_API_KEY = savedKey; });

const task = { taskId: 'jev.task', mode: 'edit', language: 'json', allowedFiles: ['answer.json'], protectedFiles: [], protectedSnapshots: {},
  acceptanceCriteria: ['Return {"answer": 391} for 17*23.'], policy: { repairBudget: 1, totalDeadlineMs: 5000, requiredReviewers: 2, requireReportStore: false } };
const answer = (questions, values) => ({ model: 'jev-test', answers: Object.fromEntries(Object.keys(questions).map(k => [k, values[k]])) });

test('planWithJev maps the choice to adapter settings and keeps the underspecified probability', async () => {
  let seen;
  const judge = async request => { seen = request; return answer(request.questions, { plan: { choice: 'reason', confidence: 0.9 }, underspecified: { noul: 0.1 } }); };
  const plan = await planWithJev(task, { judge });
  assert.equal(plan.plan, 'reason');
  assert.deepEqual({ ...plan.settings }, { ...DEFAULT_JEV_PLAN_POLICY.reason });
  assert.equal(plan.underspecified, 0.1);
  assert.match(plan.evidence.requestSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual([...seen.state.task.acceptanceCriteria], task.acceptanceCriteria);
  const direct = await planWithJev(task, { judge: async r => answer(r.questions, { plan: { choice: 'direct' }, underspecified: { noul: 0 } }) });
  assert.deepEqual({ ...direct.settings }, { reasoningEffort: 'none', maxOutputTokens: 1024 });
});

test('malformed or failed Jev answers are refused with named codes', async () => {
  const bad = [
    async r => answer(r.questions, { plan: { choice: 'think-hard' }, underspecified: { noul: 0.1 } }),
    async r => answer(r.questions, { plan: { choice: 'direct' }, underspecified: { noul: 1.5 } }),
    async () => ({ model: 'jev-test', answers: { plan: { choice: 'direct' } } }),
    async () => null,
  ];
  for (const judge of bad) await assert.rejects(() => planWithJev(task, { judge }), { code: 'JEV_RESPONSE_INVALID' });
  await assert.rejects(() => planWithJev(task, { judge: async () => { throw new Error('network'); } }), { code: 'JEV_UNAVAILABLE' });
  await assert.rejects(() => planWithJev(task, {}), { code: 'JEV_JUDGE_REQUIRED' });
});

test('the Jev reviewer is advisory by default and gates only when asked', async () => {
  const judge = p => async r => answer(r.questions, { satisfies: { noul: p } });
  const candidate = { files: [{ path: 'answer.json', content: '{"answer": 390}' }] };
  const advisory = await createJevReviewer({ id: 'jev.review', judge: judge(0.1) }).review({ task, candidate, tests: { status: 'PASS' }, binding: { runId: 'r' } });
  assert.equal(advisory.status, 'PASS');
  assert.match(advisory.evidence.summary, /0\.10 \(advisory\)/);
  const gated = await createJevReviewer({ id: 'jev.review', judge: judge(0.1), gate: true, threshold: 0.3 }).review({ task, candidate, tests: null, binding: {} });
  assert.equal(gated.status, 'FAIL');
  assert.equal(gated.evidence.findings[0].code, 'JEV_LIKELY_INCORRECT');
  const down = await createJevReviewer({ id: 'jev.review', judge: async () => { throw new Error('x'); } }).review({ task, candidate, binding: {} });
  assert.equal(down.status, 'UNAVAILABLE');
  assert.throws(() => createJevReviewer({ id: 'jev.review', judge: judge(1), threshold: 2 }), { code: 'JEV_THRESHOLD_INVALID' });
});

test('a gated summary stays on the same side of the threshold as the decision', async () => {
  const judge = p => async r => answer(r.questions, { satisfies: { noul: p } });
  const candidate = { files: [{ path: 'answer.json', content: '{"answer": 390}' }] };
  const shown = summary => {
    const match = /criterion ([0-9]+(?:\.[0-9]+)?) /u.exec(summary);
    assert.ok(match, summary);
    return Number(match[1]);
  };
  const review = (p, threshold) => createJevReviewer({ id: 'jev.review', judge: judge(p), gate: true, threshold }).review({ task, candidate, tests: { status: 'PASS' }, binding: {} });
  for (const p of [0.496, 0.499, 0.4999]) {
    const fail = await review(p, 0.5);
    assert.equal(fail.status, 'FAIL', String(p));
    assert.ok(shown(fail.evidence.summary) < 0.5, fail.evidence.summary);
    assert.match(fail.evidence.summary, /\(gate below 0\.5\)/u);
    assert.equal(fail.evidence.reason, fail.evidence.summary);
  }
  const pass = await review(0.494, 0.494);
  assert.equal(pass.status, 'PASS');
  assert.ok(shown(pass.evidence.summary) >= 0.494, pass.evidence.summary);
  const low = await review(0.1, 0.5);
  assert.equal(low.status, 'FAIL');
  assert.match(low.evidence.summary, /0\.10 \(gate below 0\.5\)/u);
});

test('a caller-supplied judge is called with one argument', async () => {
  const candidate = { files: [{ path: 'answer.json', content: '{"answer": 391}' }] };
  let argc = 0;
  // arguments.length counts values actually passed. An arrow would see the enclosing call instead.
  function judge(request, second) {
    argc = arguments.length;
    if (second !== undefined) throw Object.assign(new Error('JEV_UNAVAILABLE'), { code: 'JEV_UNAVAILABLE' });
    return answer(request.questions, { satisfies: { noul: 0.91 } });
  }
  const review = await createJevReviewer({ id: 'jev.review', judge }).review({
    task, candidate, tests: { status: 'PASS' }, binding: {}, signal: new AbortController().signal,
  });
  assert.equal(argc, 1);
  assert.equal(review.status, 'PASS');
  assert.match(review.evidence.summary, /0\.91 \(advisory\)/);
});

test('a workflow deadline or host abort stops the in-flight Jev review', async () => {
  const saved = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'tsk_test_0123456789abcdef';
  const timeouts = () => process.getActiveResourcesInfo().filter(name => name === 'Timeout').length;
  const reviewTask = { taskId: 'jev.task', mode: 'review', language: 'json', allowedFiles: ['answer.json'], protectedFiles: [], protectedSnapshots: {},
    acceptanceCriteria: ['Return {"answer": 391} for 17*23.'], policy: { repairBudget: 0, totalDeadlineMs: 300, requiredReviewers: 1, requireReportStore: false } };
  const supplied = createCandidate({ files: [{ path: 'answer.json', content: '{"answer": 391}' }] }, { authorId: 'author.one' });
  const pass = binding => ({ status: 'PASS', evidence: { ...binding, reason: '' } });
  const adaptersFor = reviewer => ({
    authorizeContext: { authorize: ({ binding }) => pass(binding) },
    staticChecks: { check: ({ binding }) => ({ status: 'PASS', evidence: { ...binding, findings: [], reason: '' } }) },
    tests: { run: ({ binding }) => ({ status: 'PASS', evidence: { ...binding, assertionsExecuted: 1, assertionsPassed: 1, failures: [], reason: '' } }) },
    reviewers: [reviewer],
  });
  const hang = capture => (_url, request) => new Promise((_, reject) => {
    capture.signal = request.signal;
    request.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  try {
    const deadline = {};
    const beforeDeadline = timeouts();
    const started = performance.now();
    const timed = await runWorkflow(reviewTask, { adapters: adaptersFor(createJevReviewer({ id: 'jev.review', judge: 'typesafe', timeoutMs: 5000, fetch: hang(deadline) })), candidate: supplied, candidateAuthorId: 'author.one' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(timed.outcome, 'TIMED_OUT');
    assert.equal(timed.code, 'DEADLINE_EXCEEDED');
    assert.equal(deadline.signal.aborted, true);
    assert.ok(performance.now() - started < 2000);
    assert.equal(timeouts(), beforeDeadline);
    const host = new AbortController();
    const cancelled = {};
    const beforeCancel = timeouts();
    const running = runWorkflow({ ...reviewTask, policy: { ...reviewTask.policy, totalDeadlineMs: 5000 } }, {
      signal: host.signal, candidate: supplied, candidateAuthorId: 'author.one',
      adapters: adaptersFor(createJevReviewer({ id: 'jev.review', judge: 'typesafe', timeoutMs: 5000, fetch: hang(cancelled) })),
    });
    const abortOnce = () => { if (cancelled.signal && !host.signal.aborted) host.abort(); };
    const startedCancel = performance.now();
    while (!cancelled.signal && performance.now() - startedCancel < 2000) await new Promise(resolve => setImmediate(resolve));
    abortOnce();
    const report = await running;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(report.outcome, 'CANCELLED');
    assert.equal(report.code, 'ABORTED');
    assert.equal(cancelled.signal.aborted, true);
    assert.ok(performance.now() - startedCancel < 2000);
    assert.equal(timeouts(), beforeCancel);
  } finally { if (saved === undefined) delete process.env.TYPESAFE_API_KEY; else process.env.TYPESAFE_API_KEY = saved; }
});

test('an advisory Jev reviewer runs inside a workflow without changing its outcome', async () => {
  const draft = { files: [{ path: 'answer.json', content: '{"answer": 391}' }] };
  const report = await runWorkflow(task, { adapters: {
    authorizeContext: { authorize: ({ binding }) => ({ status: 'PASS', evidence: { ...binding, reason: '' } }) },
    author: { id: 'author.one', draft: ({ binding }) => ({ candidate: draft, evidence: { ...binding, candidateFingerprint: createCandidate(draft, { authorId: 'author.one' }).fingerprint, note: 'd' } }), repair: () => { throw new Error('no'); } },
    staticChecks: { check: ({ binding }) => ({ status: 'PASS', evidence: { ...binding, findings: [], reason: '' } }) },
    tests: { run: ({ binding }) => ({ status: 'PASS', evidence: { ...binding, assertionsExecuted: 1, assertionsPassed: 1, failures: [], reason: '' } }) },
    reviewers: [
      { id: 'reviewer.one', review: ({ binding, reviewerId }) => ({ status: 'PASS', evidence: { ...binding, reviewerId, findings: [], summary: 's', reason: '' } }) },
      createJevReviewer({ id: 'jev.review', judge: async r => answer(r.questions, { satisfies: { noul: 0.2 } }) }),
    ] } });
  assert.equal(report.outcome, 'COMPLETED');
  assert.match(report.stages.filter(s => s.stage === 'review').map(s => s.evidence.summary).join(' '), /0\.20 \(advisory\)/);
});

test('a built-in client passed as a function is cancelled with the review', async () => {
  let requestSignal;
  const judge = createJevJudge({ apiKey: 'fixture-key', fetch: (_url, { signal }) => { requestSignal = signal; return new Promise(() => {}); } });
  const reviewer = createJevReviewer({ id: 'jev.reviewer', judge });
  const host = new AbortController();
  const review = reviewer.review({ task, candidate: { files: [] }, tests: { status: 'PASS' }, binding: {}, signal: host.signal });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requestSignal.aborted, false);
  host.abort();
  // The client aborts itself at its timeout too, so check that the cancel stopped it at once.
  assert.equal(requestSignal.aborted, true);
  assert.equal((await review).evidence.reason, 'JEV_UNAVAILABLE');
});

test('a task with only acceptance criteria can be planned', async () => {
  const judge = async request => answer(request.questions, { plan: { choice: 'direct', confidence: 0.9 }, underspecified: { noul: 0.1 } });
  const plan = await planWithJev({ acceptanceCriteria: ['Return the exact integer sum.'] }, { judge });
  assert.equal(plan.plan, 'direct');
});
