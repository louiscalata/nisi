// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

function setting(name, fallback, minimum, maximum) {
  const raw = process.env[name] ?? String(fallback);
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be a decimal integer from ${minimum} to ${maximum}`);
  }
  return value;
}

function runProperty(name, seed, iterations, deadline, budgetMs) {
  return new Promise((resolve, reject) => {
    let current;
    let timer;
    const timeout = new Error(`Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    const fail = cause => {
      clearTimeout(timer);
      const input = current ? JSON.stringify(current) : 'No input reached yet';
      reject(new Error(`NISI_FUZZ_SEED=${seed} NISI_FUZZ_ITERATIONS=${iterations}\n${input}`, { cause }));
    };
    if (performance.now() >= deadline) {
      fail(timeout);
      return;
    }
    const worker = new Worker(new URL(import.meta.url), { workerData: { name, seed, iterations } });
    timer = setTimeout(() => {
      fail(timeout);
      void worker.terminate();
    }, Math.max(0, deadline - performance.now()));
    worker.on('message', message => {
      if (Object.hasOwn(message, 'failure')) fail(message.failure);
      else current = message;
    });
    worker.once('error', fail);
    worker.once('exit', code => {
      clearTimeout(timer);
      if (performance.now() >= deadline) fail(timeout);
      else if (code !== 0) fail(new Error(`Fuzz worker exited with code ${code}`));
      else resolve();
    });
  });
}

if (isMainThread) {
  const seed = setting('NISI_FUZZ_SEED', 0x4e495349, 1, 0xffffffff);
  const iterations = setting('NISI_FUZZ_ITERATIONS', 128, 1, 1_000_000);
  const budgetMs = setting('NISI_FUZZ_TIMEOUT_MS', 12_000, 1, 600_000);
  const deadline = performance.now() + budgetMs;
  for (const [name, label] of [
    ['canonical', 'canonical JSON round-trip and refusal codes'],
    ['reports', 'validate-data report classifications'],
    ['journals', 'journal, store and anchor reader integrity'],
  ]) {
    test(`fuzz ${label}`, () => runProperty(name, seed, iterations, deadline, budgetMs));
  }
} else {
  const { properties, seededRandom } = await import('./properties.mjs');
  const { name, seed, iterations } = workerData;
  try {
    const exercise = properties[name](seededRandom(seed));
    for (let iteration = 1; iteration <= iterations; iteration++) {
      exercise((operation, input) => parentPort.postMessage({
        iteration, operation, input: Buffer.isBuffer(input) ? { hex: input.toString('hex') } : input,
      }));
    }
  } catch (failure) {
    parentPort.postMessage({ failure });
  }
}
