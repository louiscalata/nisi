// Regression tests for the file policy and Apple adapter. They target
// input traps, same-size mutation, item-map validation, and digest contracts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { consent, sha, write } from './helpers/content-fixtures.mjs';
import { canonicalizeJSONV1 } from '../canonical/canonical-json-v1.mjs';
import { stubProbe } from './helpers/afm-probe.mjs';
import { createAFMContentExecutor, APPLE_CONTENT_PROMPT_VERSION } from '../gate/afm-content-executor.mjs';
import { restoreAFMStubLauncher } from './afm-stub-launcher.mjs';

const directories = [];
function tempRoot() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nisi-component-')));
  directories.push(dir);
  return dir;
}
test.afterEach(() => { for (const dir of directories.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
test.after(restoreAFMStubLauncher);

test('content item traps and symbol extras are CONTENT_ITEM_INVALID before reads or admission count', () => {
  const root = tempRoot();
  const file = write(root, 'safe.txt', 'safe');
  for (const item of [
    new Proxy({ filePath: file, kind: 'text' }, { ownKeys() { throw new Error('trap'); } }),
    { get filePath() { throw new Error('trap'); }, kind: 'text' },
    { filePath: file, get kind() { throw new Error('trap'); } },
    { filePath: file, kind: 'text', [Symbol('unexpected')]: true },
  ]) {
    const { grant } = consent(root, { grantId: 'candidate.grant' });
    const result = grant.admitContent(item);
    assert.equal(result.ok, false, String(result.code));
    assert.equal(result.code, 'CONTENT_ITEM_INVALID');
    assert.equal(grant.status().admittedItems, 0);
  }
});

test('same-size in-place mutation between read and final identity check is CONTENT_CHANGED_DURING_READ', () => {
  const root = tempRoot();
  const file = write(root, 'safe.txt', '0123456789');
  const { grant } = consent(root, { grantId: 'candidate.grant' });
  const originalReadSync = fs.readSync;
  let mutated = false;
  let beforeMutation, afterMutation;
  fs.readSync = (...args) => {
    const count = originalReadSync(...args);
    if (!mutated) {
      mutated = true;
      beforeMutation = fs.fstatSync(args[0]);
      const writer = fs.openSync(file, fs.constants.O_WRONLY);
      try {
        fs.writeSync(writer, Buffer.from('abcdefghij'), 0, 10, 0);
        // A same-size write can retain the reported mtime on Windows when it
        // occurs within one timestamp tick. Force a distinct mtime so the
        // final fstat must observe the in-place mutation on every platform.
        fs.futimesSync(writer, beforeMutation.atime, new Date(beforeMutation.mtimeMs + 86_400_000));
      } finally { fs.closeSync(writer); }
      afterMutation = fs.fstatSync(args[0]);
    }
    return count;
  };
  try {
    const result = grant.admitContent({ filePath: file, kind: 'text' });
    assert.equal(mutated, true);
    assert.equal(afterMutation.size, beforeMutation.size);
    assert.notEqual(afterMutation.mtimeMs, beforeMutation.mtimeMs);
    assert.equal(fs.readFileSync(file, 'utf8'), 'abcdefghij');
    assert.equal(result.ok, false);
    assert.equal(result.code, 'CONTENT_CHANGED_DURING_READ');
    assert.equal(grant.status().admittedItems, 0);
  } finally {
    fs.readSync = originalReadSync;
  }
});

test('executor rejects malformed item maps and snapshots valid mappings at construction', async () => {
  const root = tempRoot();
  const file = write(root, 'safe.txt', 'safe');
  const { grant } = consent(root, { grantId: 'candidate.grant' });
  const malformedItems = [
    null, [], {}, {task: null}, {task: []}, {task: {filePath: file}},
    {task: {filePath: 1, kind: 'text'}}, {task: {filePath: file, kind: 1}},
    {task: {filePath: file, kind: 'text', extra: true}},
    {task: {get filePath() {throw new Error('trap');}, kind: 'text'}},
    {task: {filePath: file, get kind() {throw new Error('trap');}}},
    { task: { filePath: file, kind: 'text', [Symbol('unexpected')]: true } },
    new Proxy({ task: { filePath: file, kind: 'text' } }, { ownKeys() { throw new Error('trap'); } }),
  ];
  for (const items of malformedItems) {
    const probe = stubProbe(tempRoot());
    const result = createAFMContentExecutor({ binary: probe.file, binarySHA256: probe.sha, grant, items });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'ITEMS_REFUSED');
  }

  const probe = stubProbe(tempRoot());
  const items = { task: { filePath: file, kind: 'text' } };
  const made = createAFMContentExecutor({ binary: probe.file, binarySHA256: probe.sha, grant, items });
  assert.equal(made.ok, true, made.code);
  items.task.filePath = path.join(root, 'missing.txt');
  delete items.task;
  const out = await made.execute(Buffer.from('request'), { taskId: 'task' });
  assert.equal(out.ok, true, out.code);
  assert.equal(made.readings()[0].contentSha256, sha(Buffer.from('safe')));
});

test('legacy payload digest remains exact while execution digest binds task identity', async () => {
  const root = tempRoot();
  const file = write(root, 'safe.txt', 'safe');
  const { grant } = consent(root, { grantId: 'candidate.grant' });
  const probe = stubProbe(tempRoot());
  const made = createAFMContentExecutor({
    binary: probe.file, binarySHA256: probe.sha, grant,
    items: { 'task.one': { filePath: file, kind: 'text' } }, timeoutMs: 10000,
  });
  assert.equal(made.ok, true, made.code);
  const packet = Buffer.from('request-bytes');
  const out = await made.execute(packet, { taskId: 'task.one' });
  assert.equal(out.ok, true, out.code);
  const reading = made.readings()[0];
  for (const value of [made.readings(), reading, reading.evidence, reading.evidence.limitationCodes]) assert.ok(Object.isFrozen(value));
  assert.throws(() => { reading.evidence.limitationCodes.push('extra'); }, TypeError);
  assert.equal(made.readings()[0].evidence.limitationCodes.length, 2);
  const expectedLegacyPayload = sha(Buffer.from(
    `nisi/content-observation/v1\0${sha(packet)}\0${reading.evidence.consentDigest}\0` +
    `${reading.evidence.contentSha256}\0${reading.evidence.advisorySha256}`, 'utf8'));
  assert.equal(out.payloadSha256, expectedLegacyPayload);

  const evidenceDigest = canonicalizeJSONV1(Buffer.from(JSON.stringify(reading.evidence), 'utf8')).sha256;
  const expectedExecution = sha(Buffer.from(
    `nisi/content-execution/v1\0${APPLE_CONTENT_PROMPT_VERSION}\0${sha('task.one')}\0` +
    `${probe.sha}\0${sha(packet)}\0${evidenceDigest}`, 'utf8'));
  assert.equal(reading.executionSha256, expectedExecution);
  assert.equal(reading.promptVersion, APPLE_CONTENT_PROMPT_VERSION);

  const second = createAFMContentExecutor({
    binary: probe.file, binarySHA256: probe.sha, grant,
    items: { 'task.one': { filePath: file, kind: 'text' }, 'task.two': { filePath: file, kind: 'text' } }, timeoutMs: 10000,
  });
  assert.equal((await second.execute(packet, { taskId: 'task.one' })).ok, true);
  assert.equal((await second.execute(packet, { taskId: 'task.two' })).ok, true);
  assert.notEqual(second.readings()[0].executionSha256, second.readings()[1].executionSha256);
});
