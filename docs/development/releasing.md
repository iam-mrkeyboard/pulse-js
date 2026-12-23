# Releasing

**Updated** 2026-12-23. Only the maintainer cuts releases. Contributors never create tags or GitHub releases.

## Versioning policy

Defined in [decision 0013](../decisions/0013-versioning-before-1-0.md):

- A **minor** release (`0.x.0`) may break public APIs, the `.pulse` format or the [compiler–runtime contract](../architecture/compiler-runtime-contract.md). Every break has a migration note in the CHANGELOG.
- A **patch** release (`0.x.y`) never breaks anything.
- `sokudo` and `create-sokudo` always share a version. The VS Code extension has its own.
- After 1.0, Semantic Versioning applies in full.

## When to release

A release is a small set of finished improvements, not a finished list of issues. Run this check after every merge to `master`.

**Release a minor version when any of these is true:**

- A theme is finished: something you can describe to users in one sentence, such as "lists are faster and tables work".
- Two changes that can break an app are waiting. More than two makes upgrading hard.
- Four weeks have passed since the last release, and `master` has something users would notice.

**Release a patch right away** for a security problem, or for a crash or data loss that the last release introduced.

**Do not release yet when:**

- something that worked in the last release is broken on `master`
- a change is half done, for example the compiler has it and the runtime does not
- a fix for a privately reported vulnerability is ready but not included

Open issues are not a reason to wait, even when they are in the milestone. Move them to a later one. Known bugs that existed in the last release do not block the next one.

**Keep milestones small.** One theme, and about ten issues at most. When a milestone grows past that, split it. A bug found on the way goes to a later milestone unless unreleased work caused it.

## Where the version lives

All of these change together, in one commit:

| File | Field |
| --- | --- |
| `package.json` in the root, `apps/docs` and `examples/counter` | `version` |
| `packages/sokudo/package.json` | `version` |
| `packages/create-sokudo/package.json` | `version`, and the `sokudo` dependency range in `templates/basic/package.json` |
| `packages/sokudo/src/version.ts` | `VERSION` (printed by `sokudo --version`) |
| `CHANGELOG.md` | A dated `## [x.y.z] - YYYY-MM-DD` section |

`tests/version.test.ts` checks that they agree.

## Release checklist

1. **Decide what is in.** Run the check [above](#when-to-release). Move the milestone's open issues to a later one ([roadmap](../roadmap.md)).
2. **Review written.** Pass the [release review gate](../roadmap.md#release-review-gate) and save it as `docs/reviews/<version>.md`. It covers:
   - the tests and the speed comparison, step by step in [testing before a release](release-testing.md)
   - the real-browser hydration and CSP check ([testing](testing.md#hydration-and-csp-checks-in-a-real-browser))
   - sizes against the budgets
   - docs that match the release
3. **Progress recorded.** Add the release's row to the [progress table](../roadmap.md#progress), measured in the same run as the previous release, and put the same result in the description of its GitHub milestone.
4. **CHANGELOG.** Move `Unreleased` into a dated section with Added, Changed, Fixed, Security and Removed. List every break with a migration note. Link issues and pull requests.
5. **Version bump.** Update every file in the table above, in one commit: `chore(release): vX.Y.Z`.
6. **Verify from a clean checkout:**

   ```bash
   bun run clean && bun install --frozen-lockfile
   bun run build && bun run typecheck && bun test
   ```

7. **Check the packages.** `bun run check:package` makes a new app with the packed packages, builds it, and clicks its counter in Chrome ([testing](testing.md#the-packages)).
8. **Tag and release.** Tag the release commit `vX.Y.Z`, push the tag, and create a GitHub release from it with the CHANGELOG section as notes.
9. **Publish to npm** (below).
10. **After release.** Add an empty `## [Unreleased]` section to the CHANGELOG, update the README and docs site if they quote versions or sizes, and close the milestone.

## Publishing to npm

`sokudo` and `create-sokudo` have never been published ([#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49)). Both names were free on 2026-12-23. npm does not allow publishing a package [only to reserve its name](https://docs.npmjs.com/policies/disputes), so the first version must work. A beta of v0.20 is enough.

**The first time, by hand.** npm sets up trusted publishing in the settings of a package, so the package has to exist first.

1. Make an npm account and turn on two-factor authentication.
2. Set the version to `0.20.0-beta.1` (every file [above](#where-the-version-lives)), then run steps 6 and 7 of the checklist.
3. Publish `sokudo` first, because a new app depends on it:

   ```bash
   npm login
   cd packages/sokudo && npm publish --access public --tag beta
   cd ../create-sokudo && npm publish --access public --tag beta
   ```

4. Check it as a user, in an empty folder: `bun create sokudo@beta my-app`.
5. For both packages, open Settings on npmjs.com, add a trusted publisher (GitHub Actions, this repository, workflow `publish.yml`, environment `npm`), and disallow tokens. npm deletes a trusted publisher that has not published within two days, so do this just before the next release.

**After that, from GitHub.** Tag the release, then start [`publish.yml`](../../.github/workflows/publish.yml):

```bash
gh workflow run publish.yml -f tag=v0.20.0
```

It runs every check again on the tag, and publishes both packages. A version with a `-` in it goes to the `beta` channel, so `bun create sokudo` keeps installing the last finished version. No npm token is stored anywhere. npm shows which commit and workflow built a package (provenance), but only [when the repository is public](https://docs.npmjs.com/trusted-publishers).

## Security releases

A fix for a privately reported vulnerability follows [SECURITY.md](../../SECURITY.md):

1. Develop it in a private fork or temporary private branch linked to the advisory.
2. Release it as a patch.
3. Publish the advisory at the same time, and link it from the CHANGELOG's Security section.

No details appear in public issues, commits or docs before the release ([security model](../architecture/security.md#reporting-and-disclosure)).

## The VS Code extension

Released separately, when the extension changes, from `packages/vscode-extension`:

1. Bump `version` in its `package.json` and update its own CHANGELOG.
2. `bun run compile` and `bun run package` to build the `.vsix`.
3. Install the `.vsix` locally and open `apps/docs` to check highlighting, completions and diagnostics.
4. `bun run publish` (`vsce publish`) with the publisher token.

The extension is still named `pulse-framework` and is not built in CI ([#59](https://github.com/iam-mrkeyboard/pulse-js/issues/59), [#87](https://github.com/iam-mrkeyboard/pulse-js/issues/87)). Rename it before its next release.
