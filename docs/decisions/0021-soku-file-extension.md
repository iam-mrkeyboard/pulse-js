# 0021 Component files end in `.soku`

**Status** Accepted (owner, 2026-12-29), for v0.21. Both endings work, `.pulse` gives a warning, `sokudo convert` changes an app, and our own files have the new name. The VS Code extension does not know `.soku` yet. Replaces "The `.pulse` file extension stays" in [0012](0012-rename-to-sokudo.md).

**Context.** The framework has been called Sokudo since v0.20, but every component file still carries the old name. Each new app makes that harder to change ([#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86)). v0.21 changes how people write state ([0020](0020-plain-javascript-state.md)), so they have to go through their files anyway.

**Decision.** `Counter.pulse` becomes `Counter.soku`.

- **Both work in v0.21.** `.pulse` gives a warning there, and stops working in v0.23. That was to be v0.22, which became a small release (2027-01-02). `sokudo build` and `sokudo dev` give one warning for all files, and not for those in packages, which only their authors can change.
- **One command changes an app**: the names of the files, the imports of them, and the new syntax of 0020. People change their files once.
- **Two files that differ only in the ending**, such as `Card.pulse` and `Card.soku` in one folder, stop the build. An old copy that stays behind would be changed, or shown, by mistake. A package can have both, for apps on an older version.
- **What is in the file does not change with its name.** It stays HTML with a `<script>` and a `<style>`.

Alternatives considered:

- **Keep `.pulse`.** No work for anyone, but the old name stays forever.
- **`.jsx` or `.tsx`.** Editors know them, but they promise JSX, and these files are HTML.
- **`.sk`.** Shorter, but GitHub gives it to other languages.
- **`.sokudo`.** Clear, but long to type and read in every import.

**Consequence.** The compiler, `sokudo dev`, the template of `bun create sokudo`, the docs, the examples and the VS Code extension all change. In this repository that is done in two steps, so that open branches keep working: first both endings work, and at the end of v0.21 the command changes our own files.
