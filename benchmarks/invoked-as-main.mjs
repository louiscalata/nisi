// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Compare real paths so a symlinked checkout still runs as main.
export function invokedAsMain(moduleUrl) {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    // A missing argv path means this module was imported, not invoked.
    return false;
  }
}
