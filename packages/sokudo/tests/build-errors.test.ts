/** A mistake that stops a build is named with its file, line and column, and nothing else is printed (#149, #156). */
import { expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from '../src/bundler/index';
import { createDefaultConfig } from '../src/bundler/types';
import { writeFiles } from './helpers/fixture';

/** What a build says about a page, and what it prints on the way. */
async function tryBuild(files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sokudo-build-errors-')));
  const printed: string[] = [], spies = (['warn', 'error', 'log'] as const).map((name) => spyOn(console, name).mockImplementation((...args) => { printed.push(args.join(' ')); }));
  try {
    writeFiles(root, files);
    const { success, errors } = await build(createDefaultConfig({ root }));
    // The compiler names files from the folder where the command runs.
    const plain = (text: string) => text.replaceAll(`${root}/`, '').replaceAll(`${path.relative(process.cwd(), root)}/`, '');
    return { success, errors: errors.map(({ file, message }) => `${plain(file)}: ${plain(message)}`), printed: printed.map(plain) };
  } finally {
    for (const spy of spies) spy.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
const live = 'const [n, setN] = createSignal(0);';

const cases: [name: string, files: Record<string, string>, error: string][] = [
  ['a script that is not JavaScript', { 'index.pulse': '<script>\n  const x = ;\n</script>\n<p>{x}</p>' }, 'src/pages/index.pulse: Sokudo Error: the script is not valid JavaScript: Unexpected token (src/pages/index.pulse:2:13)'],
  // As in a page, </script> ends a script wherever it is (#279).
  ...['"</script>"', "'a </script> b'", '`</script>`', '`\n</script>`', '1; /* </script> */'].flatMap((value): typeof cases => ['', ' lang="ts"'].map((lang) => [
    `a script${lang} with ${JSON.stringify(value)}`, { 'index.soku': `<script${lang}>\n  const tag = ${value};\n</script>\n<p>{tag}</p>` },
    `If </script> is in it, the script ends there, also in text and in a comment. Write <\\/script> (src/pages/index.soku:2:`])),
  ['a line comment with the end of a script', { 'index.soku': '<script>\n  let a = 1; // until </script>\n</script>\n<p>{a}</p>' }, 'In a script, </script> ends it also in text and in a comment. Write <\\/script> there (src/pages/index.soku:3:1)'],
  // The same goes for </style> in CSS (#294).
  ...[['.a::after { content: "', '"; }'], [".a::after { content: '", "'; }"], ['/* ', ' */ .a { color: red }'], ['.a { color: red }\n/* "don\'t"\n ', '\n*/']].map(([before, after]): typeof cases[number] => [
    `styles with ${JSON.stringify(`${before}</style>${after}`)}`, { 'index.soku': `<p class="a">a</p>\n<style>\n${before}</style>${after}\n</style>` },
    `</style> ends the styles here, also in text and in a comment. Write <\\/style> (src/pages/index.soku:${2 + before!.split('\n').length}:${before!.split('\n').at(-1)!.length + 1})`]),
  ['a </style> too many', { 'index.soku': '<p class="a">a</p>\n<style>.a::after { content: "x" } /* y */</style></style>' }, '</style> closes nothing: there is no open <style> here (src/pages/index.soku:2:50)'],
  ['text without an end', { 'index.soku': "<script>\n  const a = 'b;\n  const c = 1;\n</script>\n<p>{a}</p>" }, 'the script is not valid JavaScript: Unterminated string constant (src/pages/index.soku:2:13)'],
  ['a signal in one', { 'index.pulse': '<script>\n  const [a, setA] = createSignal(;\n</script>\n<p>{a}</p>' }, 'src/pages/index.pulse: Sokudo Error: the script is not valid JavaScript: Unexpected token (src/pages/index.pulse:2:34)'],
  ['a component that is not there', { 'index.pulse': `<script>\n  import Nope from '../Nope.pulse';\n  ${live}\n</script>\n<Nope />{n}` }, 'src/pages/index.pulse: there is no ../Nope.pulse (src/pages/index.pulse:2:21)'],
  ['a file that is not there', { 'index.pulse': `<!-- A page -->\n\n<script>\n  ${live}\n  import {\n    a } from '../lib/a';\n</script>\n<p>{n}{a}</p>` }, 'src/pages/index.pulse: Could not resolve: "../lib/a" (src/pages/index.pulse:6:14)'],
  ['a name that a file does not export', { 'index.pulse': `<script>\n  import { b } from '../a';\n  ${live}\n</script>\n<p>{n}{b}</p>`, '../a.ts': 'export const a = 1;' }, 'a.ts" for import "b" (src/pages/index.pulse:2:12)'],
  ['a mistake in a TypeScript file', { 'index.pulse': `<script>\n  import { a } from '../a';\n  ${live}\n</script>\n<p>{n}{a}</p>`, '../a.ts': 'export const a = 1;\nexport const b = ;' }, 'src/a.ts: Unexpected ; (src/a.ts:2:18)'],
  ['markup that a browser changes', { 'index.pulse': `<script>\n  ${live}\n</script>\n<main>\n  <p>a <div>x</div>{n}</p>\n</main>` }, 'src/pages/index.pulse: Sokudo Error: <div> cannot be inside <p>. Browsers move or drop it, so the page would not match this component (src/pages/index.pulse:5:8)'],
  ['text in a table', { 'index.pulse': `<script>\n  ${live}\n</script>\n<table>\n  {n}\n</table>` }, 'src/pages/index.pulse: Sokudo Error: {n} cannot be directly in <table>. Browsers move or drop it, so the page would not match this component (src/pages/index.pulse:5:4)'],
];
for (const [name, files, error] of cases) test(name, async () => {
  const { success, errors, printed } = await tryBuild(Object.fromEntries(Object.entries(files).map(([file, code]) => [path.join('src/pages', file), code])));
  expect(success).toBe(false);
  expect(errors).toEqual([expect.stringContaining(error)]);
  expect(printed).toEqual([]);
});

test('an import that is written differently in the compiled code still names the file', async () => {
  const { errors } = await tryBuild({ 'src/pages/index.pulse': `<script>\n  ${live}\n  const load = () => [n, import('../lazy')];\n</script>\n<p>{load()}</p>` });
  expect(errors).toEqual(['src/pages/index.pulse: Could not resolve: "../lazy"']);
});

test('in a page without a script, markup that a browser changes gives a warning', async () => {
  const { success, printed } = await tryBuild({ 'src/pages/index.pulse': '<main>\n  <p>a <div>x</div></p>\n  <p><b>fine</b></p>\n</main>' });
  expect(success).toBe(true);
  expect(printed).toEqual(['⚠ <div> cannot be inside <p>. Browsers move or drop it (src/pages/index.pulse:2:8)']);
});

test('the end of a script can be in text, as the message says', async () => {
  const { success, errors } = await tryBuild({ 'src/pages/index.soku': '<script>\n  const tag = "<\\/script>"; // also <\\/script> here\n</script>\n<p>{tag}</p>' });
  expect([success, errors]).toEqual([true, []]);
});

test('the end of the styles can be in text and in a comment, as the message says', async () => {
  const { success, errors } = await tryBuild({ 'src/pages/index.soku': '<p class="a">a</p>\n<style>/* <\\/style> */ .a::after { content: "<\\/style>" }</style>\n<p>b</p>' });
  expect([success, errors]).toEqual([true, []]);
});
