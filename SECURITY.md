# Security Policy

## Supported versions

Sokudo is pre-1.0. Security fixes are released as a patch on the latest minor version only.

| Version | Supported |
| --- | --- |
| 0.18.x (and the unreleased Sokudo rename on `master`) | ✅ |
| < 0.18 | ❌ |

## Scope

In scope:

- **Generated output.** The HTML, CSS and JavaScript that Sokudo produces: escaping, CSP guarantees, hydration.
- **The browser runtime** (`sokudo/runtime/*`).
- **Build and development tools:** `sokudo build`, `sokudo dev`, `sokudo preview` and the CLI, including what the dev server exposes on the network.
- **Published packages:** `sokudo`, `create-sokudo` and the VS Code extension, plus their release process.

Out of scope:

- Vulnerabilities in an application's own code or server.
- Issues that need a malicious `.pulse` component to be installed. Component code runs with the developer's permissions at build time, like any npm package.

The full threat model is in [docs/architecture/security.md](docs/architecture/security.md).

## Reporting a vulnerability

**Please do not open a public GitHub issue, pull request or discussion for security vulnerabilities.**

Report privately using **GitHub Security Advisories**:

1. Open https://github.com/iam-mrkeyboard/pulse-js/security/advisories
2. Click **New draft security advisory**
3. Describe the issue, its impact, the affected versions and, if possible, a minimal reproduction

If you cannot use Security Advisories, contact the maintainer through a private channel listed on their GitHub profile. Still avoid posting exploit details publicly.

## What happens next

1. We acknowledge the report and confirm whether it is in scope.
2. We develop the fix privately and agree a disclosure date with you.
3. We release a patch, publish the advisory with credit to you (unless you prefer otherwise), and link it from the CHANGELOG.
