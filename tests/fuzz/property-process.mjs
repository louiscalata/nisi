// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { inspect } from 'node:util';
import { properties, seededRandom } from './properties.mjs';

const fixtures = {
  'native-stall': record => {
    record('native stall', null);
    pbkdf2Sync('fuzz', 'watchdog', 200_000_000, 32, 'sha256');
  },
  'assertion-failure': record => {
    record('assertion failure', 42);
    assert.equal(42, 7);
  },
  'symbol-failure': record => {
    record('symbol failure', 42);
    throw Symbol('original failure');
  },
};

function send(message) {
  writeFileSync(1, `${JSON.stringify(message)}\n`);
}

const [name, rawSeed, rawIterations] = process.argv.slice(2);
const iterations = Number(rawIterations);
try {
  let iteration = 1;
  const record = (operation, input) => send({
    iteration, operation, input: Buffer.isBuffer(input) ? { hex: input.toString('hex') } : input,
  });
  const exercise = fixtures[name] ?? properties[name](seededRandom(Number(rawSeed)), record);
  for (; iteration <= iterations; iteration++) exercise(record);
  send({ completed: true });
} catch (failure) {
  send({ failure: inspect(failure, { customInspect: false, depth: 6 }) });
}
