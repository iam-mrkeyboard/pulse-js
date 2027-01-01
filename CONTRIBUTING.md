# Contributing to Sokudo

Thanks for helping improve Sokudo. This file covers how to propose a change. How to set up, test and release lives in [`docs/development`](docs/development/setup.md), so it is written down only once.

## Before you start

- **Set up the repository:** [docs/development/setup.md](docs/development/setup.md) (requirements, install, layout).
- **Run the checks:** [docs/development/testing.md](docs/development/testing.md).
- **Know what the code must do:** the [specs](docs/specs/) list every requirement and its status. The [roadmap](docs/roadmap.md) says which issues are planned for which release.
- **Pick an issue,** or open one before starting a large change, so the approach can be agreed first.

## Making a change

1. Branch from `master`.
2. Keep the pull request focused on one issue. Say why the change is needed and how you verified it.
3. **Bug fixes** add a test that fails before the fix.
4. **Behavior changes** update the matching spec in `docs/specs/`: status, requirement and the test that checks it.
5. **Changes that a user can notice** update the user docs in the same pull request: the page in `apps/docs` that covers it (or a new page), the package's README when it mentions it, and the examples when they show it. If no page fits, say in the pull request which page should cover it.
6. **Design changes** add a decision record in `docs/decisions/`. This covers changes to the component format, a public API, the [compiler–runtime contract](docs/architecture/compiler-runtime-contract.md), the security guarantees or the toolchain.
7. **Performance claims** include before and after numbers ([benchmarks](docs/research/benchmarks.md)).
8. Add a line to the `Unreleased` section of [CHANGELOG.md](CHANGELOG.md). Breaking changes include a migration note.
9. Wait for CI to pass. Fill out the pull request template and link the issue.

Do not force-push shared branches (`master` or integration branches) without maintainer agreement.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
feat(compiler): parse <script> with acorn
fix(runtime): dispose effects created inside effects
docs(specs): mark RX-FR-12 met
test: cover keyed List swap
bench: record hydrate vs remount medians
chore(release): v0.19.0
```

Scopes are optional. Mark breaking changes with `!` after the type or a `BREAKING CHANGE:` footer.

## Releases

Releases are small and frequent, and do not wait for every issue in a milestone. Only the maintainer tags and publishes. When and how is in [docs/development/releasing.md](docs/development/releasing.md).

## Code of conduct

By participating you agree to uphold our [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). Never open a public issue for an unfixed security bug.
