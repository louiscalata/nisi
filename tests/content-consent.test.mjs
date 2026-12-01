// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0

// Contract tests for the consent boundary itself.
//
// The gate is the only thing standing between caller-supplied files and a
// model, so these tests are written against the failure modes that would make
// it useless: a grant that is not what it appears to be, a path that leaves the
// approved root by a route other than its own name, and a grant that outlives
// its own declaration.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canonicalizeJSONV1 } from '../canonical/canonical-json-v1.mjs';
import { createContentConsent, CONTENT_CONSENT_LIMITS, ALLOWED_CONTENT_KINDS } from '../gate/content-consent.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
// Every temp folder a test makes is removed after the file finishes, so a run
// does not leave dozens of directories behind (observed on Windows and macOS).
const created = [];
const track = dir => { created.push(dir); return dir; };
test.after(() => { for (const dir of created) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } } });
const tempRoot = () => track(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'consent-'))));

function declaration(scopeRoot, overrides = {}) {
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

const bytesOf = value =>
  Buffer.from(canonicalizeJSONV1(Buffer.from(JSON.stringify(value), 'utf8')).canonical, 'utf8');

function make(scopeRoot, overrides, clock = () => Date.now()) {
  return createContentConsent(bytesOf(declaration(scopeRoot, overrides)), { clock });
}

function grantOf(scopeRoot, overrides, clock) {
  const made = make(scopeRoot, overrides, clock);
  assert.equal(made.ok, true, made.code);
  return made.grant;
}

function write(root, name, contents) {
  const file = path.join(root, name);
  fs.writeFileSync(file, contents);
  return file;
}

test('a grant must be presented as canonical bytes', () => {
  const root = tempRoot();
  const value = declaration(root);
  assert.equal(createContentConsent(JSON.stringify(value), { clock: () => 0 }).code, 'CONSENT_BYTES_REFUSED');
  assert.equal(createContentConsent(Buffer.alloc(0), { clock: () => 0 }).code, 'CONSENT_BYTES_REFUSED');
  assert.equal(createContentConsent(Buffer.alloc(9000, 0x20), { clock: () => 0 }).code, 'CONSENT_BYTES_REFUSED');
  // valid JSON, valid declaration, but not canonical: spacing and key order
  const spaced = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
  assert.equal(createContentConsent(spaced, { clock: () => 0 }).code, 'CONSENT_NONCANONICAL');
  const reordered = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(value).reverse())), 'utf8');
  assert.equal(createContentConsent(reordered, { clock: () => 0 }).code, 'CONSENT_NONCANONICAL');
  assert.equal(createContentConsent(Buffer.from('not json', 'utf8'), { clock: () => 0 }).code, 'CONSENT_NONCANONICAL');
  for (const value of [null, 7, 'declaration', []]) {
    assert.equal(createContentConsent(bytesOf(value), { clock: () => 0 }).code, 'CONSENT_DECLARATION_REFUSED');
  }
});

test('a grant is refused unless every declared boundary is the boundary', () => {
  const root = tempRoot();
  const refusals = [
    { destination: 'PRIVATE_CLOUD_COMPUTE' },
    { networkEgress: true },
    { contentPersisted: true },
    { transcriptPersisted: true },
    // reserved: nothing in this project can witness a real user-interface action
    { consentClass: 'CAPTURED_USER_INTERFACE_ACTION' },
    { lifetimeMs: CONTENT_CONSENT_LIMITS.maxLifetimeMs + 1 },
    { maxContentBytes: CONTENT_CONSENT_LIMITS.maxContentBytes + 1 },
    { maxAdvisoryChars: CONTENT_CONSENT_LIMITS.maxAdvisoryChars + 1 },
    { allowedKinds: [] },
    { allowedKinds: ['json', 'json'] },
    { allowedKinds: ['executable'] },
    // One valid kind must not mask a different unsupported kind.
    { allowedKinds: ['json', 'executable'] },
    { scopeRoot: 'relative/path' },
    { scopeRoot: `/${'a'.repeat(1024)}` },
    { generation: 0 },
    { grantId: 'Not An ID' },
    { schemaVersion: 2 },
    { kind: 'nisi-content-consent-v2' },
  ];
  for (const override of refusals) {
    const made = make(root, override);
    assert.equal(made.ok, false, JSON.stringify(override));
    assert.equal(made.code, 'CONSENT_DECLARATION_REFUSED', JSON.stringify(override));
  }
  const atPathLimit = make(`/${'a'.repeat(1023)}`);
  assert.equal(atPathLimit.ok, true, 'a scope root of exactly 1024 characters is accepted');
  assert.equal(make(`/${'a'.repeat(1024)}`).code, 'CONSENT_DECLARATION_REFUSED',
    'a scope root longer than 1024 characters is refused');
  // a missing key and an unexpected key are both refusals
  const short = { ...declaration(root) }; delete short.lifetimeMs;
  assert.equal(createContentConsent(bytesOf(short), { clock: () => 0 }).code, 'CONSENT_DECLARATION_REFUSED');
  const long = { ...declaration(root), alsoAllowed: 'everything' };
  assert.equal(createContentConsent(bytesOf(long), { clock: () => 0 }).code, 'CONSENT_DECLARATION_REFUSED');
});

test('a valid grant admits content inside its scope and returns the file, not the caller claim', () => {
  const root = tempRoot();
  const grant = grantOf(root);
  const file = write(root, 'a.json', '{"hello":"world"}');
  const out = grant.admitContent({ filePath: file, kind: 'json' });
  assert.equal(out.ok, true, out.code);
  assert.equal(out.code, 'CONTENT_ADMITTED');
  assert.equal(out.bytes.toString('utf8'), '{"hello":"world"}');
  assert.equal(out.contentSha256, sha(fs.readFileSync(file)));
  assert.equal(out.contentBytes, 17);
  assert.equal(out.maxAdvisoryChars, 256);
  assert.equal(out.consentDigest, grant.digest);
  // no authority is implied by admitting content
  assert.equal(out.authorizing, false);
  assert.equal(out.certificationGranted, false);
  assert.equal(grant.status().admittedItems, 1);
});

test('scope is a path boundary, not a string prefix', () => {
  const root = tempRoot();
  const sibling = track(`${root}-evil`);
  fs.mkdirSync(sibling);
  const grant = grantOf(root);
  const smuggled = write(sibling, 'a.json', '{"secret":true}');
  assert.equal(grant.admitContent({ filePath: smuggled, kind: 'json' }).code, 'CONTENT_OUT_OF_SCOPE');
});

test('a symlink cannot carry content across the boundary', () => {
  const root = tempRoot();
  const outside = tempRoot();
  const grant = grantOf(root);
  const target = write(outside, 'secret.json', '{"secret":true}');
  const link = path.join(root, 'innocent.json');
  fs.symlinkSync(target, link);
  assert.equal(grant.admitContent({ filePath: link, kind: 'json' }).code, 'CONTENT_OUT_OF_SCOPE');
  // and the same through a linked directory
  const linkedDir = path.join(root, 'linked');
  fs.symlinkSync(outside, linkedDir);
  assert.equal(grant.admitContent({ filePath: path.join(linkedDir, 'secret.json'), kind: 'json' }).code,
    'CONTENT_OUT_OF_SCOPE');
  assert.equal(grant.status().admittedItems, 0);
});

test('"link/.." is judged by the file the operating system opens for that path', () => {
  const root = tempRoot();
  const outside = tempRoot();
  const grant = grantOf(root);
  write(root, 'ok.json', '{"where":"inside"}');
  write(outside, 'ok.json', '{"where":"outside"}');
  fs.mkdirSync(path.join(outside, 'sub'));
  fs.symlinkSync(path.join(outside, 'sub'), path.join(root, 'link'));
  // Built by hand: path.join would remove "link/.." before the gate sees it.
  const requested = [root, 'link', '..', 'ok.json'].join(path.sep);
  const opened = fs.readFileSync(requested, 'utf8');
  const result = grant.admitContent({ filePath: requested, kind: 'json' });
  if (process.platform === 'win32') {
    // Windows opens root/ok.json for this path, so admitting it is correct.
    assert.equal(opened, '{"where":"inside"}');
    assert.equal(result.ok, true, result.code);
    assert.equal(result.bytes.toString('utf8'), opened);
  } else {
    // POSIX opens outside/ok.json, so the request is outside the scope.
    assert.equal(opened, '{"where":"outside"}');
    assert.equal(result.code, 'CONTENT_OUT_OF_SCOPE');
    assert.equal(grant.status().admittedItems, 0);
    fs.rmSync(path.join(outside, 'ok.json'));
    assert.equal(grant.admitContent({ filePath: requested, kind: 'json' }).code, 'CONTENT_PATH_UNRESOLVABLE');
  }
  assert.equal(grant.admitContent({ filePath: path.join(root, 'ok.json'), kind: 'json' }).ok, true);
});

test('each item is checked on its own terms', () => {
  const root = tempRoot();
  const grant = grantOf(root);
  const cases = [
    [{ filePath: write(root, 'a.md', '# hi'), kind: 'markdown' }, 'CONTENT_KIND_REFUSED'],
    [{ filePath: write(root, 'a.json', '{}'), kind: 'binary' }, 'CONTENT_KIND_REFUSED'],
    [{ filePath: 'relative.json', kind: 'json' }, 'CONTENT_PATH_INVALID'],
    [{ filePath: path.join(root, 'absent.json'), kind: 'json' }, 'CONTENT_PATH_UNRESOLVABLE'],
    [{ filePath: root, kind: 'json' }, 'CONTENT_OUT_OF_SCOPE'],
    [{ filePath: write(root, 'empty.json', ''), kind: 'json' }, 'CONTENT_EMPTY'],
    [{ filePath: write(root, 'big.json', 'x'.repeat(4097)), kind: 'json' }, 'CONTENT_BYTE_LIMIT'],
    [{ filePath: write(root, 'bad.txt', Buffer.from([0xff, 0xfe, 0x00])), kind: 'text' }, 'CONTENT_NOT_UTF8'],
    [{ filePath: write(root, 'a.json', '{}') }, 'CONTENT_ITEM_INVALID'],
    [{ filePath: write(root, 'a.json', '{}'), kind: 'json', extra: 1 }, 'CONTENT_ITEM_INVALID'],
    ['not an item', 'CONTENT_ITEM_INVALID'],
    [null, 'CONTENT_ITEM_INVALID'],
    [[], 'CONTENT_ITEM_INVALID'],
  ];
  for (const [item, code] of cases) {
    assert.equal(grant.admitContent(item).code, code, JSON.stringify(item));
  }

  const exactLimit = grantOf(root, { maxContentBytes: 4 });
  const fourBytes = write(root, 'four.json', 'four');
  const admitted = exactLimit.admitContent({ filePath: fourBytes, kind: 'text' });
  assert.equal(admitted.ok, true, admitted.code);
  assert.equal(admitted.contentBytes, 4);

  // a directory inside the scope is refused as a non-file, not read
  const inner = path.join(root, 'inner');
  fs.mkdirSync(inner);
  assert.equal(grant.admitContent({ filePath: inner, kind: 'json' }).code, 'CONTENT_NOT_REGULAR_FILE');
  assert.equal(grant.status().admittedItems, 0);
});

test('a grant does not outlive its declared lifetime', () => {
  const root = tempRoot();
  let now = 1000;
  const grant = grantOf(root, { lifetimeMs: 500 }, () => now);
  const item = { filePath: write(root, 'a.json', '{}'), kind: 'json' };
  assert.equal(grant.admitContent(item).ok, true);
  now = 1499;
  assert.equal(grant.admitContent(item).ok, true);
  now = 1500;
  assert.equal(grant.admitContent(item).code, 'CONSENT_EXPIRED');
  assert.equal(grant.status().live, false);
  assert.equal(grant.status().refusalIfNotLive, 'CONSENT_EXPIRED');
});

test('a clock that moves backwards is refused, not trusted', () => {
  const root = tempRoot();
  let now = 5000;
  const grant = grantOf(root, {}, () => now);
  const item = { filePath: write(root, 'a.json', '{}'), kind: 'json' };
  now = 4999;
  assert.equal(grant.admitContent(item).code, 'CONSENT_CLOCK_REGRESSION');
  now = -1;
  assert.equal(grant.admitContent(item).code, 'CONSENT_CLOCK_INVALID');
});

test('revocation is immediate and terminal', () => {
  const root = tempRoot();
  const grant = grantOf(root);
  const item = { filePath: write(root, 'a.json', '{}'), kind: 'json' };
  assert.equal(grant.admitContent(item).ok, true);
  assert.equal(grant.revoke().code, 'CONSENT_REVOKED_BY_HOLDER');
  assert.equal(grant.admitContent(item).code, 'CONSENT_REVOKED');
  grant.revoke();
  assert.equal(grant.admitContent(item).code, 'CONSENT_REVOKED');
  assert.equal(grant.status().live, false);
});

test('a grant reports what it is and claims nothing more', () => {
  const root = tempRoot();
  const made = make(root);
  const status = made.grant.status();
  assert.equal(status.consentClass, 'WRITTEN_DECLARATION');
  assert.equal(status.destination, 'ON_DEVICE_APPLE_FOUNDATION_MODELS_ONLY');
  assert.equal(status.networkEgress, false);
  assert.equal(status.consentDigest, made.consentDigest);
  assert.match(made.consentDigest, /^[0-9a-f]{64}$/);
  for (const flag of ['authorizing', 'modelExecuted', 'promotionGranted', 'certificationGranted']) {
    assert.equal(status[flag], false, flag);
    assert.equal(made[flag], false, flag);
  }
  // two identical declarations digest identically; one changed field does not
  assert.equal(make(root).consentDigest, made.consentDigest);
  assert.notEqual(make(root, { maxContentBytes: 4095 }).consentDigest, made.consentDigest);
});

test('the declared limits are the module constants, not per-call opinions', () => {
  assert.deepEqual(ALLOWED_CONTENT_KINDS, ['json', 'markdown', 'text']);
  assert.equal(Object.isFrozen(ALLOWED_CONTENT_KINDS), true);
  assert.equal(Object.isFrozen(CONTENT_CONSENT_LIMITS), true);
  const root = tempRoot();
  assert.equal(createContentConsent(bytesOf(declaration(root)), { clock: () => 0, extra: 1 }).code,
    'CONFIGURATION_REFUSED');
  assert.equal(createContentConsent(bytesOf(declaration(root)), { clock: 'noon' }).code, 'CONFIGURATION_REFUSED');
  assert.equal(createContentConsent(bytesOf(declaration(root)), null).code, 'CONFIGURATION_REFUSED');
  assert.equal(createContentConsent(bytesOf(declaration(root)), { clock: () => -1 }).code, 'CONSENT_CLOCK_INVALID');
  assert.equal(createContentConsent(bytesOf(declaration(root)), { clock: () => { throw new Error('x'); } }).code,
    'CONSENT_CLOCK_INVALID');
});

test('the consent digest is pinned to its v1 domain string', () => {
  const root = path.join(tempRoot(), '\u00e9\u{10000}');
  const grantBytes = bytesOf(declaration(root, { generation: Number.MAX_SAFE_INTEGER }));
  const made = createContentConsent(grantBytes, { clock: () => 0 });
  assert.equal(made.ok, true, made.code);
  const expected = sha(Buffer.concat([Buffer.from('nisi/content-consent/v1\0', 'utf8'), grantBytes]));
  assert.equal(made.consentDigest, expected);
  const escaped = Buffer.from(grantBytes.toString('utf8').replace('\u00e9', '\\u00e9'));
  assert.equal(createContentConsent(escaped, { clock: () => 0 }).code, 'CONSENT_NONCANONICAL');
});

test('unexpected hashing failures during grant construction throw', t => {
  const grantBytes = bytesOf(declaration(path.resolve('consent-fixture')));
  const hash = Object.getPrototypeOf(createHash('sha256'));
  const update = hash.update;
  const failure = new Error('hash failed');
  for (const failDuringCanonicalization of [true, false]) {
    const mock = t.mock.method(hash, 'update', function (input, ...args) {
      if (failDuringCanonicalization || Buffer.isBuffer(input)) throw failure;
      return update.call(this, input, ...args);
    });
    try {
      assert.throws(() => createContentConsent(grantBytes, { clock: () => 0 }), error => error === failure);
    } finally { mock.mock.restore(); }
  }
});

test('later clock failures are named refusals and status samples the clock once', () => {
  const root = tempRoot(), filePath = write(root, 'clock.txt', 'clock');
  for (const operation of ['admitContent', 'status']) {
    let calls = 0;
    const grant = grantOf(root, {}, () => { if (calls++ === 0) return 0; throw new Error('clock exploded'); });
    const result = operation === 'status' ? grant.status() : grant.admitContent({ filePath, kind: 'text' });
    if (operation === 'status') {
      assert.equal(result.live, false);
      assert.equal(result.refusalIfNotLive, 'CONSENT_CLOCK_INVALID');
    } else assert.equal(result.code, 'CONSENT_CLOCK_INVALID');
    assert.equal(calls, 2, 'one construction sample and one operation sample');
  }
  let calls = 0;
  const grant = grantOf(root, { lifetimeMs: 2 }, () => calls++);
  const status = grant.status();
  assert.equal(calls, 2);
  assert.equal(status.live, true);
  assert.equal(status.refusalIfNotLive, null);
  assert.equal(grant.status().refusalIfNotLive, 'CONSENT_EXPIRED');
});

test('a final-component replacement after validation is refused before content is returned', () => {
  const root = tempRoot(), outside = tempRoot();
  const filePath = write(root, 'safe.txt', 'PUBLIC');
  const secret = write(outside, 'secret.txt', 'SECRET');
  const grant = grantOf(root);
  const original = fs.lstatSync;
  let replaced = false;
  fs.lstatSync = function(target, ...args) {
    const result = original.call(fs, target, ...args);
    if (target === filePath && !replaced) { replaced = true; fs.unlinkSync(filePath); fs.symlinkSync(secret, filePath); }
    return result;
  };
  try {
    const result = grant.admitContent({ filePath, kind: 'text' });
    assert.equal(replaced, true);
    assert.equal(result.ok, false);
    assert.equal('bytes' in result, false);
    assert.equal(grant.status().admittedItems, 0);
  } finally { fs.lstatSync = original; }
});

test('file kind is a declared label; the v1 policy does not parse JSON content', () => {
  const root = tempRoot();
  const filePath = write(root, 'label.txt', 'plain UTF-8, not JSON');
  const result = grantOf(root).admitContent({ filePath, kind: 'json' });
  assert.equal(result.ok, true);
  assert.equal(result.kind, 'json');
  assert.equal(result.bytes.toString(), 'plain UTF-8, not JSON');
});

for (const expired of [false, true]) test(`clock rollback after ${expired ? 'expiry' : 'admission'} cannot revive consent`, t => {
  const root = tempRoot(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let now = 100;
  const grant = grantOf(root, { lifetimeMs: 10 }, () => now);
  const item = { filePath: write(root, 'fixture.txt', 'fixture'), kind: 'text' };
  now = expired ? 110 : 105;
  assert.equal(grant.admitContent(item).code, expired ? 'CONSENT_EXPIRED' : 'CONTENT_ADMITTED');
  now = expired ? 106 : 104;
  assert.equal(grant.admitContent(item).code, expired ? 'CONSENT_EXPIRED' : 'CONSENT_CLOCK_REGRESSION');
  assert.equal(grant.status().live, false);
});

test('hard links are refused at the opened file boundary', t => {
  const root = tempRoot(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const scope = path.join(root, 'scope'); fs.mkdirSync(scope);
  const outside = write(root, 'fixture.txt', 'public-test-fixture');
  const linked = path.join(scope, 'linked.txt'); fs.linkSync(outside, linked);
  assert.equal(grantOf(scope).admitContent({ filePath: linked, kind: 'text' }).code, 'CONTENT_HARDLINK_REFUSED');
});
