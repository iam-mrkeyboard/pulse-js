/** Compiled code has names of its own, such as `_$x`. A variable of any name works next to them (#277). */
import { expect, test } from 'bun:test';
import * as acorn from 'acorn';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { buildFixture } from './helpers/fixture';

const folder = path.join(import.meta.dir, '../src/server');
/** Every word that follows `_$` in the compiler. */
const words = new Set(fs.readdirSync(folder).filter((file) => file.endsWith('.ts')).flatMap((file) => [...fs.readFileSync(path.join(folder, file), 'utf8').matchAll(/_\$([A-Za-z]\w*)/g)].map(([, word]) => word!)));
const isName = (word: string) => { try { acorn.parse(`let ${word}`, { ecmaVersion: 'latest', sourceType: 'module' }); return true; } catch { return false; } };
const compile = (source: string) => new ComponentCompiler(createDefaultConfig()).compile(path.join(process.cwd(), 'src/A.soku'), source);

test('state from a list or an object can have the name of a helper', async () => {
  const names = [...words].filter(isName), failed: string[] = [];
  expect(names).toContain('x');
  expect(names.length).toBeGreaterThan(40);
  for (const name of names) for (const pattern of [`[${name}, other] = [1, 2]`, `{ ${name}, other } = { ${name}: 1, other: 2 }`]) {
    const code = await compile(`<script>\n  let ${pattern};\n  const more = ${name} + 1;\n</script>\n<main class={more} title={other}>{${name}}<button onClick={() => { ${name} = 9; other++; }}>a</button><List each={[1]} as="row"><i onClick={() => ${name}++}>{row}</i></List></main>`);
    try { acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }); } catch (error: any) { failed.push(`let ${pattern}: ${error.message}`); }
  }
  expect(failed).toEqual([]);
});

test('the page shows and changes it', async () => {
  const project = await buildFixture({ 'src/pages/index.soku': `<script>
  let [x, text] = [1, 'a'], { state, rest: { str } } = { state: 'b', rest: { str: 'c' } };
</script>
<main><p>{x} {text} {state} {str}</p><button onClick={() => { [x, text] = [2, 'A']; state = 'B'; str += '!'; }}>Go</button></main>` });
  try {
    expect(project.app().replace(/<!--.*?-->/g, '')).toContain('<p>1 a b c</p>');
    expect((await project.hydrate()).errors).toEqual([]);
    document.querySelector('button')!.click();
    expect(document.querySelector('p')!.textContent).toBe('2 A B c!');
  } finally { project.cleanup(); }
});
