// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRunJournal } from '../../history/run-journal-v1.mjs';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
    : JSON.stringify(value);

export const config = patch => ({ projectId: 'project-a', maxEntries: 8, heartbeatTtlMs: 10, redactPaths: [], ...patch });
export const entry = (id, patch) => ({
  id, projectId: 'project-a', runId: 'run-a', attempt: 0, candidateId: 'candidate-a', stage: 'test', receiptId: 'receipt-a',
  createdAt: 100, ttlMs: 1000, state: 'SUCCEEDED', heartbeatAt: null, retryOf: null, revokes: null,
  payload: { note: 'safe-note' }, ...patch,
});

// Serialized journal with the given ids, all appended at one clock value.
export function build(ids, { cfg, now = 100, patch } = {}) {
  const journal = createRunJournal(config(cfg));
  for (const id of ids) assert.equal(journal.append(entry(id, patch), now).status, 'APPENDED');
  return journal.serialize(now);
}

// Rewrites rows and rebuilds every hash, the way an attacker with the format can.
export function rebuild(serialized, edit, { keepFingerprints = false } = {}) {
  const lines = serialized.trimEnd().split('\n').map(line => JSON.parse(line));
  const header = lines[0];
  const rows = lines.slice(1, -1).map(line => line.record);
  edit(rows, header);
  let previous = hash('nisi-run-journal/header/v1\n' + canonical(header));
  const out = [canonical(header)];
  rows.forEach((record, index) => {
    if (!keepFingerprints) record.fingerprint = hash('nisi-run-journal/input/v1\n' + canonical(record.entry));
    const body = { seq: index + 1, previousHash: previous, record };
    previous = hash('nisi-run-journal/record/v1\n' + canonical(body));
    out.push(canonical({ type: 'entry', ...body, hash: previous }));
  });
  out.push(canonical({ type: 'footer', count: rows.length, lastHash: previous }));
  return out.join('\n') + '\n';
}
