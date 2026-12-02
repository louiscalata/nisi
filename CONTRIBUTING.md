# Contributing

Thank you for looking. This repository is published as a reference rather
than as a project seeking contributors.

**Issues are welcome.** Please open an issue if a refusal code fires on the wrong
input, a boundary can be bypassed, or the README makes a claim the code does not
support. A concrete counterexample is more useful than a general description;
a failing test is even better.

**Pull requests are not being accepted.** This is not about the quality of the
contribution. Under Apache-2.0 §5, contributions are subject to the licence
terms. I prefer to resolve provenance questions before accepting outside code,
so the answer is clear to future readers. If that policy changes, this file will
be updated.

The licence permits you to build on the code. Fork it.

## If you do open an issue

Use the bug-report form. State the exact input bytes and the exact refusal code
you expected, and leave out API keys and journal payloads. Several of the tests
here exist because an earlier version of a test asserted only that "some
exception was thrown," which turned out to constrain nothing at all.

Security reports stay off the public issue list. See [SECURITY.md](SECURITY.md).
