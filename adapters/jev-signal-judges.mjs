// Copyright 2026 Louis Calata
// SPDX-License-Identifier: Apache-2.0
// Internal, not in the package exports. Judges made by createJevJudge also take an
// abort signal. A caller's own judge gets the request only.
export const signalJudges = new WeakSet();
