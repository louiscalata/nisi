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
    let failure;
    let completed = false;
    const timeout = new Error(`Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    const errorWithInput = cause => {
      const input = current ? JSON.stringify(current) : 'No input reached yet';
      return new Error(`NISI_FUZZ_SEED=${seed} NISI_FUZZ_ITERATIONS=${iterations}\n${input}`, { cause });
    };
    if (performance.now() >= deadline) {
      reject(errorWithInput(timeout));
      return;
    }
    const recordFailure = cause => { failure ??= errorWithInput(cause); };
    const worker = new Worker(new URL(import.meta.url), { workerData: { name, seed, iterations } });
    const timer = setTimeout(() => {
      recordFailure(timeout);
      void worker.terminate();
    }, Math.max(0, deadline - performance.now()));
    worker.on('message', message => {
      if (Object.hasOwn(message, 'failure')) recordFailure(message.failure);
      else if (message.completed === true) completed = true;
      else current = message;
    });
    worker.once('error', recordFailure);
    worker.once('exit', code => {
      clearTimeout(timer);
      if (performance.now() >= deadline) recordFailure(timeout);
      else if (code !== 0) recordFailure(new Error(`Fuzz worker exited with code ${code}`));
      else if (!completed) recordFailure(new Error('Fuzz worker exited before signaling completion'));
      if (failure) reject(failure);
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
    parentPort.postMessage({ completed: true });
  } catch (failure) {
    parentPort.postMessage({ failure });
  }
}
