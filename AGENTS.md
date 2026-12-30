# Instructions for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It covers how to make a change, and links to setup, tests and specs. This file adds what agents tend to get wrong here.

## Ship often: do not wait for every feature or issue

Work that is merged but not released helps nobody. **After each merged pull request, run the release check** in [releasing](docs/development/releasing.md#when-to-release) and tell the maintainer the result in one or two lines: release now, or what exactly is still missing.

- **Say it when it is time.** If the check says release, propose that before you start the next feature.
- **Keep to the milestone.** Before you start something, name the milestone it belongs to. If it is not in the current one, ask first.
- **A new bug is not automatically part of this milestone.** File it in a later one, unless it was caused by unreleased work, loses data, or is a security problem.
- **Do not grow a milestone.** If something must come in, propose what moves out.
- **One piece at a time.** One pull request per topic. Unrelated fixes you find on the way get their own.

## Docs belong to the change

**A pull request that changes what a user can write, see or configure updates the user docs in the same pull request:**

- the page in `apps/docs` that covers it, or a new page. If none fits, say in the pull request which page should cover it.
- the README of the package, when it mentions it
- the example apps and the template, when they show it

Look for old text too: search the docs for the name of what you changed. Every code sample on the docs site has to compile (`packages/sokudo/tests/docs-samples.test.ts`), so write whole samples, not pieces with `...` in them.

## Ask first

Merging, tagging, creating a GitHub release, publishing to npm and moving issues between milestones each need the maintainer's explicit OK, every time.

Never describe an unfixed vulnerability in a commit, issue, pull request or document ([SECURITY.md](SECURITY.md)).
