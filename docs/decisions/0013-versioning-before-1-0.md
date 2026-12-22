# 0013 Versioning before 1.0

**Status** Accepted (owner, 2026-12-18).

**Context.** Sokudo is pre-1.0 and its format, API and compiler–runtime contract are still changing (v0.18 changed `mountPrimitives`' signature, for example). Users need to know what an upgrade can break. Semantic Versioning leaves 0.x releases undefined.

**Decision.**

- A **minor** release (`0.x.0`) may break public APIs, the `.pulse` format or the compiler–runtime contract. Every break is listed in the CHANGELOG under the release, with a migration note that says what to change.
- A **patch** release (`0.x.y`) never breaks anything. It contains fixes and additions only.
- A renamed or removed name keeps working for one minor release where that is practical (as the legacy `pulse/runtime` specifiers did), with a development warning.
- The framework (`sokudo`) and the scaffolder (`create-sokudo`) share a version. The VS Code extension has its own.
- After 1.0, Semantic Versioning applies in full: breaking changes only in major releases.

**Consequence.**

- Each release's CHANGELOG entry is part of the [release review gate](../roadmap.md#release-review-gate).
- Compiled output and runtime must come from the same version. A page built with 0.19 must not load the 0.20 runtime, and the bundler guarantees this by bundling the runtime into each build.
- When to release, and the full procedure, are in [development/releasing.md](../development/releasing.md).
