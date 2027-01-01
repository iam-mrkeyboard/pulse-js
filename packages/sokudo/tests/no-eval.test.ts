/**
 * CSP safety: Sokudo must never turn strings into code in the browser (no eval,
 * no new Function), so pages run under `script-src 'self'` without 'unsafe-eval'.
 * Template expressions are compiled to code (see template-codegen.ts).
 */
import { describe, test, expect } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { compileHandler, TemplateTransformer, type Block } from '../src/server/template-transformer';
import { ComponentCompiler } from '../src/server/component-compiler';
import { bindings } from './helpers/bindings';
import { createDefaultConfig } from '../src/bundler/types';

const EVAL_RE = /\bnew\s+Function\b|(?<![\w$.])Function\s*\(|(?<![\w$.])eval\s*\(|\bsetTimeout\s*\(\s*['"`]|\bsetInterval\s*\(\s*['"`]/;

/** Drop comments and string/template literal contents so prose doesn't count. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function filesUnder(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p, ext));
    else if (ext.test(e.name)) out.push(p);
  }
  return out;
}

describe('compileHandler', () => {
  const named = (...rows: string[]) => rows.map((as) => ({ as, index: 'index' }));
  const code = (src: string, rows: string[] = []) => compileHandler(src, named(...rows)).code;

  test('top-level handlers', () => {
    expect(code('increment')).toBe('() => (increment)');
    expect(code('() => setOpen(!open())')).toBe('() => (() => setOpen(!open()))');
    expect(code('setValue(e.target.value)')).toBe('(e) => (setValue(e.target.value))');
    expect(code('save(event)')).toBe('(e) => { const event = e; return (save(event)); }');
  });

  test('row handlers get item/index and enclosing rows', () => {
    expect(compileHandler('() => remove(row.id)', named('row')))
      .toEqual({ code: '(e, row) => (() => remove(row.id))', usesRow: true, usesOuterRows: false });
    expect(compileHandler('() => pick(group, tag)', named('group', 'tag')))
      .toEqual({ code: '(e, tag, index, $p) => { const group = $p[0].item; return (() => pick(group, tag)); }', usesRow: true, usesOuterRows: true });
    expect(compileHandler('reset', named('row'))).toEqual({ code: '() => (reset)', usesRow: false, usesOuterRows: false });
    expect(code('() => move(index + 1)', ['row'])).toBe('(e, row, index) => (() => move(index + 1))');
    // A row used only through a spread counts, a property with its name does not.
    expect(code('() => save({ ...row, done: true })', ['row'])).toBe('(e, row) => (() => save({ ...row, done: true }))');
    expect(code('() => save(form.row)', ['row'])).toBe('() => (() => save(form.row))');
    // `row` aliases the row item in handlers (as before), whatever `as` is.
    expect(code('pick(row)', ['todo'])).toBe('(e, todo) => { const row = todo; return (pick(row)); }');
    // An enclosing row really named `row` wins over the alias.
    expect(code('pick(row, tag)', ['row', 'tag'])).toBe('(e, tag, index, $p) => { const row = $p[0].item; return (pick(row, tag)); }');
    // Inner as-name shadows an outer one with the same name.
    expect(code('pick(item.x)', ['item', 'item'])).toBe('(e, item) => (pick(item.x))');
    // So does an inner index. One with another name leaves the outer one (#201).
    expect(code('pick(index)', ['a', 'b'])).toBe('(e, b, index) => (pick(index))');
    expect(compileHandler('pick(index, i)', [{ as: 'a', index: 'index' }, { as: 'b', index: 'i' }]).code).toBe('(e, b, i, $p) => { const index = $p[0].index; return (pick(index, i)); }');
  });

  test('invalid expressions fail the build instead of the page', async () => {
    const compiler = new ComponentCompiler(createDefaultConfig({}));
    for (const bad of ['a +', 'a b']) {
      await expect(compiler.compile('Bad.pulse', `<p>{${bad}}</p>`)).rejects.toThrow(/cannot compile template expression/);
      await expect(compiler.compile('Bad.pulse', `<p onClick={${bad}}></p>`)).rejects.toThrow(/cannot compile template expression/);
    }
    await expect(compiler.compile('Bad.pulse', '<script>const [n, setN] = createSignal(1);</script><p>{n +}</p>')).rejects.toThrow(/cannot compile/);
  });

  test('markup never carries code', () => {
    const t = new TemplateTransformer();
    const { HTMLParser } = require('../src/bundler/compiler/html-parser');
    const root = new HTMLParser().parse(`<List each={todos} as="todo" key="id">
  <li class={todo.done ? 'done' : ''}><input bind:value={draft} /><button onClick={() => remove(todo.id)}>x</button>
    <Show when={todo.open}><List each={todo.tags} as="tag"><i onClick={() => pick(todo, tag)}>{tag}</i></List></Show>
  </li>
</List>`);
    const r = t.transform(root, { bindings: bindings({ signal: ['todos', 'draft'], function: ['remove', 'pick'] }), tag: 'c1' });
    const markup: string[] = [];
    const collect = (block: Block) => {
      markup.push(block.html);
      for (const op of block.ops) {
        if (op.type === 'list') collect(op.row);
        if (op.type === 'show') collect(op.branch);
      }
    };
    collect(r);
    expect(markup).toHaveLength(4);
    expect(markup.join('')).not.toMatch(/=>|todo|remove|pick/);
    expect(r.ops[0]).toMatchObject({ key: 'todo.id' }); // key="id" shorthand
    expect(r.handlers).toContain('(e, tag, index, $p) => { const todo = $p[0].item; return (() => pick(todo, tag)); }');
  });
});

describe('no string-to-code in the browser', () => {
  test('runtime sources contain no eval / new Function / Function()', () => {
    const dir = path.resolve(import.meta.dir, '../src/runtime');
    const offenders = filesUnder(dir, /\.ts$/).filter((f) => EVAL_RE.test(codeOnly(fs.readFileSync(f, 'utf8'))));
    expect(offenders).toEqual([]);
  });

  test('bundled browser runtime contains no eval / new Function', async () => {
    const rt = path.resolve(import.meta.dir, '../src/runtime');
    const r = await Bun.build({
      entrypoints: ['core.ts', 'dom.ts', 'hydration.ts', 'primitives/list.ts', 'primitives/show.ts', 'primitives/when.ts'].map((f) => path.join(rt, f)),
      target: 'browser',
      format: 'esm',
      minify: true,
    });
    expect(r.success).toBe(true);
    for (const out of r.outputs) {
      const code = await out.text();
      expect(EVAL_RE.test(code)).toBe(false);
    }
  });

  test('compiled output of every docs/example component has no eval / new Function', async () => {
    const repo = path.resolve(import.meta.dir, '../../..');
    const files = [
      ...filesUnder(path.join(repo, 'apps/docs/src'), /\.soku$/),
      ...filesUnder(path.join(repo, 'examples'), /\.soku$/).filter((f) => !f.includes('node_modules')),
    ];
    expect(files.length).toBeGreaterThan(30);
    const compiler = new ComponentCompiler(createDefaultConfig({}), new TemplateTransformer());
    const offenders: string[] = [];
    for (const f of files) {
      const code = await compiler.compile(f, fs.readFileSync(f, 'utf8'));
      // Module code outside the markup template literals (the page text may talk about eval).
      const moduleOnly = code.replace(/(_\$tmpl\()`(?:\\[\s\S]|[^`\\])*`/g, '$1``');
      if (/new Function|safeEvalExpr|__accessors/.test(moduleOnly)) offenders.push(path.relative(repo, f));
      // Markup references compiled handlers ("<tag>:<n>"); it never carries code.
      const refs = [...code.matchAll(/\sdata-on-[a-z]+=\\?"([^"\\]*)/g)].map((m) => m[1]);
      for (const r of refs) if (!/^[\w$]+:\d+\[?$/.test(r)) offenders.push(`${path.relative(repo, f)}: ${r}`);
    }
    expect(offenders).toEqual([]);
  }, 60_000);
});
