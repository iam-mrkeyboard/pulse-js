/**
 * Writes dist/THIRD-PARTY-LICENSES.txt: the licenses of the packages that are bundled into dist/.
 * They ask to be kept with every copy.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..'), dist = path.join(root, 'dist');

/** The folders of bundled packages. Bun writes the path of each module above its code. */
export function bundledPackages(code: string): string[] {
  const names = [...code.matchAll(/^\/\/ ((?:\.\.\/)*(?:.*\/)?node_modules\/(?:@[^/\n]+\/)?[^/\n]+)\/.+$/gm)].map((match) => path.resolve(root, match[1]));
  return [...new Set(names)].sort();
}

if (import.meta.main) {
  const bundles = [...new Bun.Glob('**/*.js').scanSync(dist)].map((file) => fs.readFileSync(path.join(dist, file), 'utf8'));
  const parts = new Map<string, string>();
  for (const folder of bundledPackages(bundles.join('\n'))) {
    const { name, version, license } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
    const file = fs.readdirSync(folder).find((entry) => /^licen[cs]e(\.\w+)?$/i.test(entry));
    if (!file) throw new Error(`${name} is bundled, but has no license file (${license})`);
    parts.set(`${name} ${version}`, `${name} ${version} (${license})\n\n${fs.readFileSync(path.join(folder, file), 'utf8').trim()}\n`);
  }
  if (!parts.size) throw new Error('No bundled package found: did Bun change the comments in its output?');
  fs.writeFileSync(path.join(dist, 'THIRD-PARTY-LICENSES.txt'), [...parts.keys()].sort().map((key) => parts.get(key)).join(`\n${'-'.repeat(80)}\n\n`));
  console.log(`licenses: ${[...parts.keys()].sort().join(', ')}`);
}
