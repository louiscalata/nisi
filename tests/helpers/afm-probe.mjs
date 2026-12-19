// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { registerAFMStub } from '../afm-stub-launcher.mjs';
import { sha } from './content-fixtures.mjs';

export function writeProbe(dir, body, register = true) {
  const file = path.join(dir, 'stub');
  fs.writeFileSync(file, body, { mode: 0o755 });
  if (register) registerAFMStub(file);
  return { file, sha: sha(fs.readFileSync(file)) };
}

/** A stand-in for the probe: same framing, same evidence shape. `mutate` is a
 *  JavaScript expression applied to the evidence object before it is emitted,
 *  which is how the negative cases forge dishonest evidence. */
export function stubProbe(dir, { mutate = '', marker = null, output = 'JSON.stringify(evidence)', register = true } = {}) {
  const body = `#!${process.execPath}
const fs = require('fs'), crypto = require('crypto');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const all = fs.readFileSync(0);
const nl = all.indexOf(10);
const header = JSON.parse(all.subarray(0, nl).toString('utf8'));
const content = all.subarray(nl + 1);
${marker ? `fs.writeFileSync(${JSON.stringify(marker)}, 'spawned');` : ''}
let advisory = ('A bounded advisory reading of ' + header.kind + ' content.').slice(0, header.maxAdvisoryChars);
const evidence = {
  schemaVersion: 1, status: 'PASS', evidenceClass: 'CONSENTED_CONTENT_ADVISORY_READING',
  consentDigest: header.consentDigest, contentSha256: sha(content),
  contentBytes: content.length, kind: header.kind,
  promptSha256: sha(Buffer.from('File kind: ' + header.kind + '\\n\\n' + new TextDecoder('utf-8', {fatal:true}).decode(content), 'utf8')),
  advisory, advisoryChars: advisory.length,
  advisorySha256: sha(Buffer.from(advisory, 'utf8')),
  modelParticipation: 'PARTICIPATED', modelIdentityStatus: 'MODEL_ID_NOT_EXPOSED_BY_API',
  route: 'system-on-device-requested', quiescent: true,
  contentPersisted: false, transcriptPersisted: false, networkEgress: false,
  externalToolsEnabled: false, acceptanceAuthorityGranted: false,
  limitationCodes: ['ADVISORY_READING_NON_AUTHORIZING', 'NO_ACCEPTANCE_OR_CERTIFICATION'],
};
${mutate}
process.stdout.write(${output});
`;
  return writeProbe(dir, body, register);
}
