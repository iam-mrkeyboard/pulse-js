/** Regressions: editor tooling offers only primitives that exist; docs link to the real repo. */
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dir, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repo, rel), 'utf8');
const MISSING = ['Portal', 'Suspense', 'ErrorBoundary'];

test('VS Code extension completes / documents only implemented primitives', () => {
  const completion = read('packages/vscode-extension/server/src/completion.ts');
  const tags = completion.match(/const pulseTags = \[([^\]]*)\]/)![1];
  expect(tags.replace(/\s/g, '')).toBe("'Show','List'");
  const hover = read('packages/vscode-extension/server/src/hover.ts');
  const grammar = read('packages/vscode-extension/syntaxes/pulse.tmLanguage.json');
  for (const name of MISSING) {
    expect(completion).not.toContain(`'${name}'`);
    expect(hover).not.toContain(`${name}:`);
    expect(grammar).not.toContain(`|${name}|`);
  }
  // Both sources still parse.
  const t = new Bun.Transpiler({ loader: 'ts' });
  expect(() => t.transformSync(completion)).not.toThrow();
  expect(() => t.transformSync(hover)).not.toThrow();
  // The primitives it offers are the ones the runtime exports.
  expect(fs.existsSync(path.join(repo, 'packages/sokudo/src/runtime/primitives/show.ts'))).toBe(true);
  expect(fs.existsSync(path.join(repo, 'packages/sokudo/src/runtime/primitives/list.ts'))).toBe(true);
});

const docs = [...new Bun.Glob('apps/docs/src/**/*.soku').scanSync(repo)].sort();

test('the tests below have files to look at', () => expect(docs.length).toBeGreaterThan(30));

test('a new app and the examples do not say .pulse', () => {
  const files = ['packages/create-sokudo/templates', 'examples'].flatMap((folder) => [...new Bun.Glob(`${folder}/**/*`).scanSync({ cwd: repo, dot: true })])
    .filter((file) => !/\/(?:node_modules|dist|\.sokudo)\//.test(file));
  expect(files.length).toBeGreaterThan(10);
  for (const file of files) expect({ file, old: read(file).match(/.*\.pulse\b.*/g) }).toEqual({ file, old: null });
});

test('docs footer GitHub link points to the project repo', () => {
  const footer = read('apps/docs/src/components/Footer.soku');
  expect(footer).toContain('href="https://github.com/iam-mrkeyboard/pulse-js"');
  expect(footer).not.toContain('pulse-framework/pulse');
});

test('the docs site says Sokudo, and its links to sections work', () => {
  const idsOf = (file: string) => new Set([...read(file).matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  for (const file of docs) {
    const text = read(file), ids = idsOf(file);
    // Posts from before the rename keep the old name, and say so.
    const oldPost = Number(file.match(/\/blog\/v0[.-](\d+)/)?.[1] ?? 19) < 19;
    if (oldPost) expect({ file, note: text.includes('<OldName />') }).toEqual({ file, note: true });
    else if (!/\/blog|OldName/.test(file)) expect({ file, names: text.match(/\bPulse\b|\bpulse-(?!js)/g) }).toEqual({ file, names: null });
    const missing = [...text.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]).filter((id) => !ids.has(id));
    for (const [link, page, id] of text.matchAll(/href="(\/docs[^"#]*)#([^"]+)"/g)) if (!idsOf(`apps/docs/src/pages${page}.soku`).has(id)) missing.push(link);
    expect({ file, missing }).toEqual({ file, missing: [] });
  }
});

test('every package has the license of the repository', () => {
  for (const name of ['sokudo', 'create-sokudo']) expect(read(`packages/${name}/LICENSE`)).toBe(read('LICENSE'));
});

test('docs name only functions that exist', () => {
  const exported = new Set(['core.ts', '../bundler/types.ts'].flatMap((file) =>
    [...read(path.join('packages/sokudo/src/runtime', file)).matchAll(/^export (?:function|const) (\w+)/gm)].map((match) => match[1])));
  const pages = docs.filter((file) => !file.includes('/blog')); // Posts describe their own version.
  for (const file of ['README.md', 'packages/sokudo/README.md', 'packages/create-sokudo/templates/basic/README.md', ...pages]) {
    const missing = [...read(file).matchAll(/\b(create[A-Z]\w+|onMount|onCleanup|onError|untrack)\b/g)].map((match) => match[1]).filter((name) => !exported.has(name));
    expect({ file, missing }).toEqual({ file, missing: [] });
  }
});

test('docs do not document the nonexistent Portal primitive', () => {
  expect(read('apps/docs/src/pages/docs/primitives.soku')).not.toContain('Portal');
});

test('every source file of the package is used', () => {
  const source = path.join(repo, 'packages/sokudo/src');
  // What package.json exports or names, and what the bundler and the runtime build read by path.
  const pending = ['index', 'compiler/index', 'cli/index', 'check/mapper', ...['core', 'dom', 'hydration', 'primitives/list', 'primitives/show', 'primitives/when'].map((name) => `runtime/${name}`)]
    .map((name) => path.join(source, `${name}.ts`));
  const used = new Set(pending);
  for (const file of pending) {
    for (const [, specifier] of fs.readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const target = path.resolve(path.dirname(file), specifier.replace(/\.js$/, ''));
      const found = [`${target}.ts`, path.join(target, 'index.ts'), target].find((name) => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
      if (found && !used.has(found)) { used.add(found); pending.push(found); }
    }
  }
  const all = [...new Bun.Glob('**/*.ts').scanSync(source)];
  expect(all.filter((name) => !used.has(path.join(source, name)))).toEqual([]);
});

test('CI tests the oldest Bun we support and the one we develop on', () => {
  const versions = JSON.parse(read('.github/workflows/ci.yml').match(/bun: (\[.*\])/)![1].replaceAll("'", '"'));
  const minimum = (file: string) => JSON.parse(read(file)).engines.bun.replace('>=', '');
  expect(versions).toEqual([minimum('packages/sokudo/package.json'), JSON.parse(read('package.json')).packageManager.replace('bun@', '')]);
  expect(minimum('packages/create-sokudo/package.json')).toBe(versions[0]);
});
