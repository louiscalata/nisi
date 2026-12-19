// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import path from 'node:path';
import { CanonicalJSONErrorV1, canonicalizeJSONV1 } from '../../canonical/canonical-json-v1.mjs';
import { canonicalizeJsonV1 } from '../../serialization/canonical-json-v1.mjs';
import { anchorFileName, describeJournal, verifyAnchoredJournal, writeAnchoredJournal } from '../../history/run-journal-anchor-v1.mjs';
import { readSerializedJournal } from '../../history/run-journal-store-v1.mjs';
import { reopen } from '../../history/run-journal-v1.mjs';
import { validateData } from '../../history/validate-data.mjs';
import { build, rebuild } from '../helpers/anchor-journal.mjs';
import { canonical, hash } from '../helpers/journal-fixtures.mjs';
import { memoryAnchorFixture } from '../helpers/anchor-win32-fs.mjs';
import { validateReport, validReports } from '../validate-data-security-cases.mjs';

export function seededRandom(seed) {
  let state = seed;
  return limit => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % limit;
  };
}

const journalKeys = ['z', '9', '10', 'café', '𐀀', '\ue000'];
const keys = [...journalKeys, '__proto__'];
const characters = ['a', '\n', '\0', '"', '\\', 'é', 'e\u0301', '🧪', '\ufeff'];
const pick = (next, items) => items[next(items.length)];

function jsonValue(next, objectKeys = keys, depth = 0) {
  switch (next(depth < 4 ? 6 : 4)) {
    case 0: return null;
    case 1: return next(2) === 0;
    case 2: return pick(next, [next(2_000_001) - 1_000_000, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER]);
    case 3: return Array.from({ length: next(12) }, () => pick(next, characters)).join('');
    case 4: return Array.from({ length: next(4) }, () => jsonValue(next, objectKeys, depth + 1));
    default: return Object.fromEntries(Array.from({ length: next(5) },
      () => [pick(next, objectKeys), jsonValue(next, objectKeys, depth + 1)]));
  }
}

function rearrange(value) {
  if (Array.isArray(value)) return `[ ${value.map(rearrange).join(',\n')} ]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const fields = Object.entries(value).reverse().map(([key, item]) => `${JSON.stringify(key)} : ${rearrange(item)}`);
  return `{ ${fields.join(',\n')} }`;
}

function canonicalProperty(next) {
  return record => {
    const value = jsonValue(next);
    const source = JSON.stringify(value);
    const variant = ` \r\n ${rearrange(value)} \t`;
    record('canonical round-trip and determinism', { source, variant });
    const bytes = Buffer.from(source);
    const result = canonicalizeJSONV1(bytes);
    assert.deepEqual(JSON.parse(result.canonical), value);
    assert.equal(result.sha256, hash(result.canonical));
    assert.deepEqual(canonicalizeJSONV1(Buffer.from(result.canonical)), result);
    assert.deepEqual(canonicalizeJSONV1(Buffer.from(variant)), result);
    assert.deepEqual(canonicalizeJsonV1(Uint8Array.from(bytes)), result);
    assert.equal(bytes.toString('utf8'), source);

    const key = 97 + next(26);
    const duplicate = `{"${String.fromCharCode(key)}":${source},"\\u00${key.toString(16)}":null}`;
    const invalidInputs = [
      [Buffer.from(duplicate), 'INVALID_JSON_DUPLICATE_KEY'],
      [Buffer.from(`${source} !`), 'INVALID_JSON_SYNTAX'],
      [Buffer.from(`${next(1000)}.${next(10)}`), 'INVALID_JSON_NUMBER'],
      [Buffer.concat([bytes, Buffer.from([0x80 + next(64)])]), 'INVALID_JSON_UTF8'],
    ];
    for (const [input, code] of invalidInputs) {
      record(code, input);
      for (const canonicalize of [canonicalizeJSONV1, canonicalizeJsonV1]) {
        assert.throws(() => canonicalize(input), error =>
          error instanceof CanonicalJSONErrorV1 && error.code === code && error.message === code);
      }
    }
  };
}

function reportProperty(next) {
  return record => {
    const value = jsonValue(next);
    record('unrelated JSON', value);
    const unrelated = validateReport(validateData, value);
    assert.equal(unrelated.status, 'FAIL');
    assert.equal(unrelated.reason, 'NOTHING_CHECKED');
    assert.equal(unrelated.skipped, 1);
    assert.deepEqual(unrelated.files, [{ name: 'report.json', kind: 'json', status: 'SKIP', reason: 'NOT_A_NISI_RECORD' }]);

    const [, fixture] = pick(next, validReports);
    const report = { ...fixture, extension: value };
    record('report with generated extension', report);
    const accepted = validateReport(validateData, report);
    assert.equal(accepted.status, 'PASS');
    assert.equal(accepted.passed, 1);
    assert.equal(accepted.files[0].reason, null);
    assert.equal(accepted.files[0].outcome, report.outcome);
    assert.equal(accepted.files[0].stageCount, report.stages.length);

    const mutation = pick(next, [
      { outcome: [value] },
      { stages: [...report.stages, { stage: 'review', status: [value] }] },
      { repairAttempts: -1 - next(100) },
    ]);
    const damaged = { ...report, ...mutation };
    record('report with invalid field', damaged);
    const refused = validateReport(validateData, damaged);
    assert.equal(refused.status, 'FAIL');
    assert.equal(refused.reason, 'FILES_FAILED');
    assert.equal(refused.failed, 1);
    assert.deepEqual(refused.files, [{ name: 'report.json', kind: 'workflow-report', status: 'FAIL', reason: 'REPORT_SHAPE' }]);
  };
}

function journalProperty(next, recordSetup) {
  const ids = ['entry-a', 'entry-b', 'entry-c'];
  const serialized = build(ids);
  recordSetup('baseline journal setup', serialized);
  const original = Buffer.from(serialized);
  const fixture = memoryAnchorFixture(path, { realpath: 'present' });
  const { fs, options, journalPath, anchorDir, file } = fixture;
  const anchorPath = path.join(anchorDir, anchorFileName(options.key));
  assert.equal(writeAnchoredJournal({ ...options, serialized }).status, 'WRITTEN');
  const anchorBytes = fs.readFileSync(anchorPath);
  const verify = () => verifyAnchoredJournal(options);
  const read = () => readSerializedJournal({ path: journalPath, fs });
  assert.equal(verify().status, 'OK');
  assert.equal(read().serialized, serialized);

  function rejectJournal(record, operation, bytes, status, reason) {
    record(operation, bytes);
    const text = bytes.toString('utf8');
    const { report } = reopen(text);
    assert.equal(report.status, status);
    assert.equal(report.reason, reason);
    assert.equal(report.authorizing, false);
    file(journalPath, bytes);
    const result = read();
    assert.equal(result.status, 'REFUSED');
    assert.equal(result.reason, 'INVALID_JOURNAL');
    assert.equal(result.serialized, undefined);
    assert.throws(() => describeJournal(text), { code: text.endsWith('\n') ? 'JOURNAL_NOT_COMPLETE' : 'INVALID_JOURNAL' });
    assert.deepEqual(verify(), { status: 'JOURNAL_NOT_COMPLETE', ok: false, cause: 'INVALID_JOURNAL' });
  }

  return record => {
    fixture.calls.length = 0;
    const randomBytes = Buffer.from(Array.from({ length: next(65) }, () => next(256)));
    rejectJournal(record, 'random journal bytes', randomBytes, 'INVALID', 'HEADER');

    const end = next(original.length);
    const prefix = original.subarray(0, end);
    const truncated = prefix.includes(10);
    const reason = prefix.at(-1) === 10 ? 'MISSING_FOOTER' : 'TRUNCATED';
    rejectJournal(record, 'truncated journal', prefix, truncated ? 'INCOMPLETE' : 'INVALID', truncated ? reason : 'HEADER');

    const index = next(ids.length);
    const payload = { generated: jsonValue(next, journalKeys) };
    const lines = serialized.split('\n');
    const row = JSON.parse(lines[index + 1]);
    row.record.entry.payload = payload;
    lines[index + 1] = canonical(row);
    rejectJournal(record, 'mutated record with stale chain', Buffer.from(lines.join('\n')), 'INVALID', 'RECORD');

    const edit = rows => { rows[index].entry.payload = payload; };
    const staleFingerprint = Buffer.from(rebuild(serialized, edit, { keepFingerprints: true }));
    rejectJournal(record, 'mutated record with stale fingerprint', staleFingerprint, 'INVALID', 'RECORD');

    const rewritten = rebuild(serialized, edit);
    record('rehashed journal against original anchor', rewritten);
    file(journalPath, rewritten);
    assert.equal(reopen(rewritten).report.status, 'COMPLETE');
    assert.equal(read().verified, true);
    const verdict = verify();
    assert.equal(verdict.status, 'CONTENT_DIFFERS');
    assert.equal(verdict.ok, false);

    file(journalPath, original);
    for (const damaged of [randomBytes, anchorBytes.subarray(0, next(anchorBytes.length))]) {
      record('malformed anchor bytes', damaged);
      file(anchorPath, damaged);
      assert.deepEqual(verify(), { status: 'ANCHOR_INVALID', ok: false, cause: 'ANCHOR_FORMAT' });
    }
    file(anchorPath, anchorBytes);
  };
}

export const properties = { canonical: canonicalProperty, reports: reportProperty, journals: journalProperty };
