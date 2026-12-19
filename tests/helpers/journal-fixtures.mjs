// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
    : JSON.stringify(value);

export const config = patch => ({ projectId: 'project-a', maxEntries: 8, heartbeatTtlMs: 10, redactPaths: [], ...patch });
export const entry = (id = 'entry-a', patch) => ({
  id, projectId: 'project-a', runId: 'run-a', attempt: 0, candidateId: 'candidate-a', stage: 'test', receiptId: 'receipt-a',
  createdAt: 100, ttlMs: 1000, state: 'SUCCEEDED', heartbeatAt: null, retryOf: null, revokes: null,
  payload: { note: 'safe-note' }, ...patch,
});

// Build store input independently of the journal implementation.
export function storeJournal(payload = 'café 🌱', count = 1) {
  const header = { type: 'header', schema: 'nisi-run-journal-v1', config: { projectId: 'store', maxEntries: 10, heartbeatTtlMs: 100, redactPaths: [] }, now: 10 };
  const lines = [canonical(header)];
  let previousHash = hash('nisi-run-journal/header/v1\n' + lines[0]);
  for (let index = 0; index < count; index++) {
    const entry = { id: 'e' + (index + 1), projectId: 'store', runId: 'r1', attempt: 0, candidateId: 'c1', stage: 'test', receiptId: null, createdAt: 10, ttlMs: 100, state: 'SUCCEEDED', heartbeatAt: null, retryOf: null, revokes: null, payload };
    const record = { entry, fingerprint: hash('nisi-run-journal/input/v1\n' + canonical(entry)), retained: true };
    const body = { seq: index + 1, previousHash, record };
    previousHash = hash('nisi-run-journal/record/v1\n' + canonical(body));
    lines.push(canonical({ type: 'entry', ...body, hash: previousHash }));
  }
  lines.push(canonical({ type: 'footer', count, lastHash: previousHash }));
  return lines.join('\n') + '\n';
}
