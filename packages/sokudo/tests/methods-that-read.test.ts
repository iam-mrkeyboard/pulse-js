/** A `const` made with a method that only reads follows what changes inside the object (#278). */
import { expect, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

/** They change the object, or what they do next depends on the last time. */
const CHANGES = /^(set\w*|add|append|delete|clear|push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|getOrInsert\w*|exec|compile)$/;
/** Old names that only browsers still have, for `<b>` and the like. */
const OLD = /^(anchor|big|blink|bold|fixed|fontcolor|fontsize|italics|link|small|strike|sub|sup|toTemporalInstant|toGMTString)$/;
const START: [what: string, prototype: object, start: string, change: string][] = [
  ['date', Date.prototype, 'new Date(Date.UTC(2025, 0, 15, 1, 2, 3, 4))', 'date.setTime(Date.UTC(2031, 6, 9, 11, 12, 13, 14))'],
  ['list', Array.prototype, '[3, 1]', 'list.push(2)'],
  ['map', Map.prototype, 'new Map([[1, 2]])', 'map.set(3, 4)'],
  ['set', Set.prototype, 'new Set([1])', 'set.add(2)'],
  ['query', URLSearchParams.prototype, "new URLSearchParams('a=1')", "query.append('a', '2')"],
];
const methods = (prototype: object) => Object.getOwnPropertyNames(prototype).filter((name) => name !== 'constructor' && !CHANGES.test(name) && !OLD.test(name) && typeof Object.getOwnPropertyDescriptor(prototype, name)!.value === 'function');
/** What makes each one run without an error. */
const given = (what: string, name: string) => (/^(every|filter|find\w*|flatMap|forEach|map|some|reduce\w*)$/.test(name) ? '(v) => v' : /^(union|intersection|\w*[dD]ifference|is\w+(Of|From))$/.test(name) ? 'new Set([2])' : what === 'query' ? "'a'" : what === 'set' ? '2' : what === 'map' ? '3' : '');

test('each method of dates, lists, maps, sets and addresses', async () => {
  const all = START.flatMap(([what, prototype]) => methods(prototype).map((name) => ({ what, name, id: `${what}_${name}` })));
  expect(all.length).toBeGreaterThan(80);
  const project = await buildFixture({ 'src/pages/index.soku': `<script>
  const show = (value) => JSON.stringify(typeof value?.next === 'function' || value instanceof Set ? [...value] : value) ?? 'nothing';
  ${START.map(([what, , start]) => `let ${what} = ${start};`).join('\n  ')}
  let runs = 0;
  ${all.map(({ what, name, id }) => `const ${id} = ${what}.${name}(${given(what, name)});`).join('\n  ')}
</script>
<main><button onClick={() => { ${START.map(([, , , change]) => change).join('; ')}; runs++; }}>{runs}</button>
${all.map(({ what, name, id }) => `<i id="${id}">{show(${id})}</i><b id="${id}-now">{show(${what}.${name}(${given(what, name)}))}</b>`).join('\n')}</main>` });
  try {
    expect((await project.hydrate()).errors).toEqual([]);
    const read = () => new Map([...document.querySelectorAll('i, b')].map((el) => [el.id, el.textContent]));
    const before = read();
    document.querySelector('button')!.click();
    const after = read();
    expect(all.filter(({ id }) => after.get(id) !== after.get(`${id}-now`)).map(({ id }) => id)).toEqual([]);
    // The test sees something: most of them give something else after the change.
    expect(all.filter(({ id }) => before.get(id) !== after.get(id)).length).toBeGreaterThan(60);
  } finally { project.cleanup(); }
});
