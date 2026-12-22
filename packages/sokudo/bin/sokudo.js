#!/usr/bin/env bun
// Stable CLI entry: exists before `dist/` is built so workspace installs can link it.
import { readFileSync } from 'node:fs';

const { engines } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const bun = globalThis.Bun;
if (!bun || !bun.semver.satisfies(bun.version, engines.bun)) {
  const wanted = engines.bun.replace('>=', '');
  console.error(bun ? `Sokudo needs Bun ${wanted} or newer, and this is ${bun.version}. Run: bun upgrade` : `Sokudo runs on Bun ${wanted} or newer, not on Node.js. See https://bun.sh`);
  process.exit(1);
}
await import('../dist/cli/index.js');
