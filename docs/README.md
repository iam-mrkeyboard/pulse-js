# Sokudo engineering docs

These documents describe what Sokudo is, how it works, why it is built this way, and what comes next. They are written for contributors and maintainers. The user guide for people building apps with Sokudo is the docs website in [`apps/docs`](../apps/docs).

| Area | Start here | Use it to answer |
| --- | --- | --- |
| Product | [specs/00-overview.md](specs/00-overview.md) | Who Sokudo is for, where it must lead, what 1.0 contains, the principles every change is checked against |
| Specifications | [specs/](specs/) `01`–`07` | What the `.soku` format, reactivity, rendering, styling, build, CLI and dev server must do, and which issues track the gaps |
| Delivery | [roadmap.md](roadmap.md) | Where we are, the milestones to 1.0, their exit checks, risks and open questions |
| Decisions | [decisions/README.md](decisions/README.md) | Why the architecture is the way it is, and which choices are still open |
| Architecture | [architecture/system.md](architecture/system.md) | How a `.soku` file becomes HTML, CSS and JS, and how the packages fit together |
| Compiler–runtime contract | [architecture/compiler-runtime-contract.md](architecture/compiler-runtime-contract.md) | The markup, attributes and expression tables the compiler hands to the runtime |
| Security | [architecture/security.md](architecture/security.md) | The threat model, the CSP guarantees, and how security reports are handled |
| Research | [research/big-ideas.md](research/big-ideas.md) | The thirteen proposals for getting ahead, with evidence, cost and how to prove each |
| Research | [research/performance-experiments.md](research/performance-experiments.md) | Which speed ideas were tested in our own code, and what they gained |
| Research | [research/competitive-analysis.md](research/competitive-analysis.md) | How Sokudo compares with Solid 2, Svelte 5 and Astro 7, and where it aims to lead |
| Research | [research/performance-techniques.md](research/performance-techniques.md), [research/seo-and-loading.md](research/seo-and-loading.md), [research/routing.md](research/routing.md) | What to take from Preact, Imba, Vue Vapor, alien-signals, Qwik and Marko; how pages load and rank; lessons from React Router, TanStack, Vue Router and Solid Router |
| Research | [research/feature-gaps.md](research/feature-gaps.md), [research/benchmarks.md](research/benchmarks.md), [research/bun-vs-vite.md](research/bun-vs-vite.md) | What rivals have that Sokudo lacks, how speed and size are measured, and why Bun is the toolchain |
| Development | [development/setup.md](development/setup.md) | How to install, test, build, benchmark and release |
| Reviews | [reviews/2026-12-audit.md](reviews/2026-12-audit.md) | What the December 2026 audit checked, and what it found |
| | [reviews/0.22.0.md](reviews/0.22.0.md) | Release review of v0.22.0: named slots, and the issues that came in after v0.21.1 |
| | [reviews/0.21.1.md](reviews/0.21.1.md) | Release review of v0.21.1: fourteen fixes, for events, spaces, forms, names, dates and builds |
| | [reviews/0.21.0.md](reviews/0.21.0.md) | Release review of v0.21.0: state as plain variables, TypeScript and `sokudo convert` |
| | [reviews/0.20.4.md](reviews/0.20.4.md) | Release review of v0.20.4: twenty fixes, for imports, styles, error messages and the docs |
| | [reviews/0.20.3.md](reviews/0.20.3.md) | Release review of v0.20.3: npm packages, CSS files and aliases can be imported |
| | [reviews/0.20.2.md](reviews/0.20.2.md) | Release review of v0.20.2: eight fixes from testing the beta |
| | [reviews/0.20.1.md](reviews/0.20.1.md) | Release review of v0.20.1: one fix, and how we know that nothing else changed |
| | [reviews/0.20.0.md](reviews/0.20.0.md) | Release review of v0.20.0: results and known issues |
| | [reviews/0.19.0.md](reviews/0.19.0.md) | Release review of v0.19.0: results, exceptions and known issues |

## Keeping these docs true

- Update the relevant spec in the same pull request that changes behavior. A spec describes what the code does; anything the code does wrong is a linked issue, not a spec change.
- Add a decision record when a choice changes the component format, a public API, the compiler–runtime contract, the security guarantees, or the toolchain. Never edit an accepted record's decision: write a new record that supersedes it and update the status column in [decisions/README.md](decisions/README.md).
- Every speed or size number states its date, machine, browser and method, and links to how it was measured ([principle 4](specs/00-overview.md#product-principles)).
- When a milestone closes, update *Where we are* in [roadmap.md](roadmap.md) and the status in the root [README](../README.md) in the same commit.
- Link issues as full URLs or `#N` in this repository. Never describe an unfixed security problem here: report it privately as [SECURITY.md](../SECURITY.md) says.
