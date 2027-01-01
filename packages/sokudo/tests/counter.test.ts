/** examples/counter's component: what the compiler makes of it, and that it counts. */
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';
import { forgetEvents } from './helpers/events';

const root = path.join(import.meta.dir, '../../../examples/counter');
const file = path.join(root, 'src/components/Counter.soku');
const compile = (source: string) => new ComponentCompiler(createDefaultConfig({ root })).compile(file, source);

test('the script stays as written, and the page reads its state', async () => {
  const code = await compile(fs.readFileSync(file, 'utf8'));
  expect(code).toContain('const doubled = _$const(() => (count() * 2));');
  expect(code).toContain('_$str(count())');
  expect(code).toContain('_$tmpl(`<div class="');
});

test('the buttons count, and what is made from the count follows', async () => {
  const code = await compile(fs.readFileSync(file, 'utf8'));
  const generated = path.join(import.meta.dir, `_counter_${process.pid}.ts`);
  fs.writeFileSync(generated, code
    .replaceAll("'sokudo/runtime/dom'", "'../src/runtime/dom.ts'")
    .replaceAll("'sokudo/runtime'", "'../src/runtime/core.ts'"));
  try {
    forgetEvents();
    const { default: Counter } = await import(generated);
    const counter = Counter({});
    document.body.appendChild(counter);
    const shown = () => [...counter.querySelectorAll('p')].map((p: Element) => p.textContent);
    const click = (name: string) => counter.querySelector(`[aria-label="${name}"]`).click();
    expect(shown()).toEqual(['Count: 0', 'Doubled: 0']);
    click('One more');
    click('One more');
    expect(shown()).toEqual(['Count: 2', 'Doubled: 4']);
    click('One less');
    expect(shown()).toEqual(['Count: 1', 'Doubled: 2']);
    counter.remove();
  } finally {
    fs.rmSync(generated);
  }
});
