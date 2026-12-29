import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalChatAuthorAdapter, createLocalChatReviewerAdapter, strictJSON } from '../adapters/local-chat.mjs';

const loopback = { destination: 'LOOPBACK_HTTP', endpoint: 'http://127.0.0.1:1/v1/chat/completions' };

test('a long run of whitespace inside a reply is parsed in linear time', () => {
  const spaces = ' '.repeat(300_000);
  const started = performance.now();
  assert.equal(strictJSON(`"${spaces}"`), spaces);
  assert.ok(performance.now() - started < 2000);
  assert.deepEqual({ ...strictJSON('```json\n{"a":1}\n```') }, { a: 1 });
});

test('a call with no payload is refused without leaving its timer running', async () => {
  const timers = () => process.getActiveResourcesInfo().filter(name => name === 'Timeout').length;
  const author = createLocalChatAuthorAdapter({ ...loopback, model: 'test-model', id: 'local.author', timeoutMs: 60_000,
    fetch: async () => { throw new Error('unused'); } });
  const before = timers();
  await assert.rejects(() => author.draft(undefined), { code: 'LOCAL_CHAT_UNAVAILABLE' });
  assert.equal(timers(), before);
});

test('a null usage field is reported as invalid usage', async () => {
  const reviewer = createLocalChatReviewerAdapter({ ...loopback, model: 'rev-model', id: 'local.reviewer',
    fetch: async () => new Response(JSON.stringify({ model: 'rev-model', usage: null,
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ findings: [], summary: 'ok' }) } }] }), { status: 200 }) });
  await assert.rejects(() => reviewer.review({ task: { allowedFiles: ['a.js'] }, binding: { candidateFingerprint: '0'.repeat(64) } }),
    { code: 'LOCAL_CHAT_USAGE_INVALID' });
});
