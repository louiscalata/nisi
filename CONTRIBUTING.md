# Contributing

Thank you for looking. This repository is published as a reference rather
than as a project seeking contributors.

**Issues are welcome.** Please open an issue if a refusal code fires on the wrong
input, a boundary that can be walked around, or the README makes a claim the
code does not support. A concrete counterexample is worth more than a
description, and a failing test is worth more than either.

**Pull requests are not being accepted at the moment.** This is not about the
quality of the contribution. Under Apache-2.0 §5, contributions intentionally
submitted to the licensor for inclusion in the work are under its terms and
conditions, without additional terms or conditions, unless you explicitly
state otherwise. The licence's definition also requires that the submission
come from the copyright owner or someone authorized to act for them. Section 5
does not verify ownership or authority to submit, and it does not change a
separate licence agreement you have made with the licensor about that
contribution. I would rather resolve provenance questions properly before
taking code from anyone else than do it casually and leave the answer ambiguous
for whoever reads this repository later. If that changes, this file changes
with it.

The licence already permits you to build on the code, subject to its terms.
Fork it.

## If you do open an issue

Use the bug-report form. State the exact input bytes and the exact refusal code
you expected, and leave out API keys and journal payloads. Several of the tests
here exist because an earlier version of a test asserted only that "some
exception was thrown," which turned out to constrain nothing at all.

Security reports stay off the public issue list. See [SECURITY.md](SECURITY.md).
