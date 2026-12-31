# 0012 Rename to Sokudo

**Status** Accepted (PR #9, merged after v0.18.0, unreleased). Amended by the owner on 2026-12-18.

**Context.** The framework was published under the working name Pulse. npm already has unrelated packages under Pulse names (`pulse-framework`, for example, belongs to another maintainer). A distinct name was needed before the first npm release ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49)). *Sokudo* (速度) is Japanese for speed.

**Decision.** PR #9 renamed the user-facing package surface:

| Was | Now |
| --- | --- |
| npm package `pulse` | `sokudo` |
| CLI `pulse` | `sokudo` |
| `pulse.config.ts` | `sokudo.config.ts` |
| `import … from 'pulse/runtime'` | `'sokudo/runtime'` (and the other subpaths) |
| scaffolder | `bun create sokudo` (`create-sokudo`) |

The legacy specifiers `pulse/runtime*` and `pulse-framework/runtime*` still resolve for one release, v0.19.

**Amendment (owner, 2026-12-18):**

- **Extension.** The `.pulse` file extension stays. It is the name of the component format. (Replaced by [0021](0021-soku-file-extension.md): `.soku` from v0.21.)
- **Repository.** It is renamed from `pulse-js` to `sokudo` ([#86](https://github.com/iam-mrkeyboard/pulse-js/issues/86)).
- **Emitted names.** These get Sokudo names, with one release in which the old names still work ([#83](https://github.com/iam-mrkeyboard/pulse-js/issues/83)):
  - the DOM wrapper tags `pulse-list` and `pulse-show` (since [0019](0019-no-wrapper-elements.md) there are none)
  - the `pulse-component-*` classes (also gone)
  - the `data-pulse-*` attributes
  - the `__pulse*` globals

  Done in v0.20. Most of them had no users left and are removed instead of renamed.
- **Remaining branding.** The docs site, the VS Code extension and the error links are rebranded ([#84](https://github.com/iam-mrkeyboard/pulse-js/issues/84), [#85](https://github.com/iam-mrkeyboard/pulse-js/issues/85), [#87](https://github.com/iam-mrkeyboard/pulse-js/issues/87)).
- **License.** The copyright holder in LICENSE is "Ibrahim Keyboard".

**Consequence.**

- Renaming emitted names changes the [compiler–runtime contract](../architecture/compiler-runtime-contract.md), so the change follows [0013](0013-versioning-before-1-0.md): a minor release with a migration note.
- The `data-p-*` hydration markers are short on purpose (they keep HTML small) and are not Pulse branding. They stay unless the owner decides otherwise.
- GitHub redirects the old repository URL after the rename, but links in published packages and docs should be updated in the same release.
- The npm names `sokudo` and `create-sokudo` were still unclaimed at the December 2026 audit. Claiming them is the first step of v0.20 ([roadmap risk register](../roadmap.md#risk-register)).
