// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { after } from 'node:test';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalizeJSONV1 } from '../../canonical/canonical-json-v1.mjs';
import { createContentConsent } from '../../gate/content-consent.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Remove the suite's temporary roots when the test file finishes.
export function temporaryRoots(prefix) {
  const created = [];
  const track = dir => { created.push(dir); return dir; };
  after(() => {
    for (const dir of created) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  });
  const tempRoot = () => track(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
  return { tempRoot, track };
}

export function declaration(scopeRoot, overrides = {}) {
  return {
    kind: 'nisi-content-consent-v1', schemaVersion: 1, generation: 1,
    grantId: 'test.grant', consentClass: 'WRITTEN_DECLARATION',
    scopeRoot, allowedKinds: ['json', 'text'], maxContentBytes: 4096,
    maxAdvisoryChars: 256, lifetimeMs: 60000,
    destination: 'ON_DEVICE_APPLE_FOUNDATION_MODELS_ONLY',
    networkEgress: false, contentPersisted: false, transcriptPersisted: false,
    ...overrides,
  };
}

export const bytesOf = value =>
  Buffer.from(canonicalizeJSONV1(Buffer.from(JSON.stringify(value), 'utf8')).canonical, 'utf8');

export function makeConsent(scopeRoot, overrides, clock = () => Date.now()) {
  return createContentConsent(bytesOf(declaration(scopeRoot, overrides)), { clock });
}

export function consent(scopeRoot, overrides, clock) {
  const made = makeConsent(scopeRoot, overrides, clock);
  assert.equal(made.ok, true, made.code);
  return made;
}

export function write(root, name, contents) {
  const file = path.join(root, name);
  fs.writeFileSync(file, contents);
  return file;
}
