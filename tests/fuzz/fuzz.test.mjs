// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const propertyScript = fileURLToPath(new URL('./property-process.mjs', import.meta.url));
const teardownMs = 1_000;

function setting(name, fallback, minimum, maximum) {
  const raw = process.env[name] ?? String(fallback);
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be a decimal integer from ${minimum} to ${maximum}`);
  }
  return value;
}

function runProperty(name, seed, iterations, { deadline, budgetMs, startupMs, spawnChild = spawn }) {
  return new Promise((resolve, reject) => {
    let current;
    let failure;
    let completed = false;
    let watchdogSentKill = false;
    const budgetTimeout = new Error(`Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    let timeout = budgetTimeout;
    if (startupMs !== undefined) {
      deadline = performance.now() + startupMs;
      timeout = new Error(`Fuzz subprocess did not report input within ${startupMs} ms`);
    }
    const errorWithInput = cause => {
      const input = current ? JSON.stringify(current) : 'No input reached yet';
      const context = `NISI_FUZZ_SEED=${seed} NISI_FUZZ_ITERATIONS=${iterations} NISI_FUZZ_TIMEOUT_MS=${budgetMs}\n${input}`;
      return typeof cause === 'string' ? new Error(`${context}\n${cause}`) : new Error(context, { cause });
    };
    if (performance.now() >= deadline) {
      reject(errorWithInput(timeout));
      return;
    }
    const recordFailure = cause => { failure ??= errorWithInput(cause); };
    const child = spawnChild(process.execPath, [propertyScript, name, String(seed), String(iterations)], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    let teardownTimer;
    const armWatchdog = () => setTimeout(() => {
      recordFailure(timeout);
      teardownTimer = setTimeout(() => {
        lines.close();
        child.stdout.destroy();
        child.unref();
        reject(failure);
      }, teardownMs);
      try {
        watchdogSentKill = child.kill('SIGKILL');
      } catch (error) {
        recordFailure(error);
      }
    }, Math.max(0, Math.ceil(deadline - performance.now())));
    let timer = armWatchdog();
    lines.on('line', line => {
      try {
        const message = JSON.parse(line);
        if (Object.hasOwn(message, 'failure')) recordFailure(message.failure);
        else if (message.completed === true) completed = true;
        else {
          const now = performance.now();
          if (startupMs !== undefined && current === undefined && !failure && now < deadline) {
            clearTimeout(timer);
            deadline = now + budgetMs;
            timeout = budgetTimeout;
            timer = armWatchdog();
          }
          current = message;
        }
      } catch (error) {
        recordFailure(new Error('Invalid fuzz subprocess output', { cause: error }));
      }
    });
    lines.once('error', recordFailure);
    child.on('error', recordFailure);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      clearTimeout(teardownTimer);
      if (performance.now() >= deadline) recordFailure(timeout);
      else if (signal) recordFailure(new Error(`Fuzz subprocess was terminated by ${signal}`));
      else if (code !== 0) recordFailure(new Error(`Fuzz subprocess exited with code ${code}`));
      else if (!completed) recordFailure(new Error('Fuzz subprocess exited before signaling completion'));
      if (failure && watchdogSentKill) failure.signal = signal;
      if (failure) reject(failure);
      else resolve();
    });
  });
}

const seed = setting('NISI_FUZZ_SEED', 0x4e495349, 1, 0xffffffff);
const iterations = setting('NISI_FUZZ_ITERATIONS', 128, 1, 1_000_000);
const budgetMs = setting('NISI_FUZZ_TIMEOUT_MS', 12_000, 1, 600_000);
const deadline = performance.now() + budgetMs;
for (const [name, label] of [
  ['canonical', 'canonical JSON round-trip and refusal codes'],
  ['reports', 'validate-data report classifications'],
  ['journals', 'journal, store and anchor reader integrity'],
]) {
  test(`fuzz ${label}`, () => runProperty(name, seed, iterations, { deadline, budgetMs }));
}

test('fuzz watchdog stops a synchronous native stall', async () => {
  const budgetMs = 2_000;
  await assert.rejects(runProperty('native-stall', 1, 1, { startupMs: 12_000, budgetMs }), error => {
    assert.match(error.message, /"operation":"native stall"/);
    assert.equal(error.cause?.message, `Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    assert.equal(error.signal, 'SIGKILL');
    return true;
  });
});

test('fuzz watchdog tears down stdout held open after child exit', { timeout: 5_000 }, async t => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = signal => {
    queueMicrotask(() => child.emit('exit', null, signal));
    return true;
  };
  child.unref = t.mock.fn();
  const exited = once(child, 'exit');
  t.after(() => child.stdout.destroy());

  const budgetMs = 20;
  await assert.rejects(runProperty('held-stdout', 1, 1, {
    startupMs: 2_000,
    budgetMs,
    spawnChild() {
      queueMicrotask(() => child.stdout.write('{"operation":"held stdout"}\n'));
      return child;
    },
  }), error => {
    assert.match(error.message, /"operation":"held stdout"/);
    assert.equal(error.cause?.message, `Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    return true;
  });
  assert.deepEqual(await exited, [null, 'SIGKILL']);
  assert.equal(child.stdout.destroyed, true);
  assert.equal(child.unref.mock.callCount(), 1);
});

test('fuzz watchdog preserves the timeout when kill throws', { timeout: 5_000 }, async t => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = t.mock.fn(() => {
    throw Object.assign(new Error('synthetic kill refusal'), { code: 'ENOSYS' });
  });
  child.unref = t.mock.fn();
  t.after(() => child.stdout.destroy());

  const budgetMs = 20;
  await assert.rejects(runProperty('kill-refusal', 1, 1, {
    startupMs: 2_000,
    budgetMs,
    spawnChild() {
      queueMicrotask(() => child.stdout.write('{"operation":"kill refusal"}\n'));
      return child;
    },
  }), error => {
    assert.match(error.message, /"operation":"kill refusal"/);
    assert.equal(error.cause?.message, `Fuzz suite exceeded its ${budgetMs} ms wall-clock budget`);
    return true;
  });
  assert.deepEqual(child.kill.mock.calls.map(call => call.arguments), [['SIGKILL']]);
  assert.equal(child.stdout.destroyed, true);
  assert.equal(child.unref.mock.callCount(), 1);
});

test('fuzz failures preserve assertion details and non-Error throws', async () => {
  const budgetMs = 5_000;
  const deadline = performance.now() + budgetMs;
  await assert.rejects(runProperty('assertion-failure', 1, 1, { deadline, budgetMs }), error => {
    assert.match(error.message, /"operation":"assertion failure","input":42/);
    assert.match(error.message, /AssertionError \[ERR_ASSERTION\]/);
    assert.match(error.message, /actual: 42\b/);
    assert.match(error.message, /expected: 7\b/);
    return true;
  });
  await assert.rejects(runProperty('symbol-failure', 1, 1, { deadline, budgetMs }), error => {
    assert.match(error.message, /"operation":"symbol failure","input":42/);
    assert.match(error.message, /Symbol\(original failure\)/);
    return true;
  });
});
