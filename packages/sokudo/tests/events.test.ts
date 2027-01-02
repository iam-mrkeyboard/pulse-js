/** Every event reaches its handlers as it reaches listeners of the browser, whether it bubbles or not (#252). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { $, buildFixture, type Fixture } from './helpers/fixture';

/** Attribute, event, and whether the browser lets it bubble. `both`: events of one's own come in two kinds. */
const EVENTS: [attribute: string, type: string, bubbles: boolean | 'both'][] = [
  ['onClick', 'click', true], ['onInput', 'input', true], ['onReset', 'reset', true], ['onPointerdown', 'pointerdown', true],
  ['onFocus', 'focus', false], ['onBlur', 'blur', false], ['onMouseenter', 'mouseenter', false], ['onLoad', 'load', false], ['onError', 'error', false], ['onToggle', 'toggle', false],
  ['onEnded', 'ended', false], ['onPlay', 'play', false], ['onTimeUpdate', 'timeupdate', false], ['onVolumeChange', 'volumechange', false], ['onLoadedMetadata', 'loadedmetadata', false],
  ['onClose', 'close', false], ['onCancel', 'cancel', false], ['onBeforeToggle', 'beforetoggle', false],
  // `scroll` and `scrollend` bubble only when the page itself scrolls.
  ['onScroll', 'scroll', false], ['onScrollEnd', 'scrollend', false],
  ['onSaved', 'saved', 'both'], ['onPicked', 'picked', 'both'],
];

/** Always the same numbers, so that a failure can be repeated. */
function numbers(seed: number) {
  return (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >> 8) % below;
  };
}

interface Part { id: number; on: { attribute: string; type: string; stops: boolean }[]; parts: Part[] }
function makeParts(pick: (below: number) => number): { root: Part; all: Part[] } {
  const all: Part[] = [], chosen = Array.from({ length: 4 }, () => EVENTS[pick(EVENTS.length)]!);
  const make = (depth: number): Part => {
    const part: Part = { id: all.length, on: [], parts: [] };
    all.push(part);
    for (const [attribute, type] of new Set(chosen)) if (pick(3)) part.on.push({ attribute, type, stops: pick(6) === 0 });
    for (let i = depth ? 1 + pick(2) : 0; i; i--) part.parts.push(make(depth - 1));
    return part;
  };
  return { root: make(4), all };
}
const html = ({ id, on, parts }: Part): string => `<div id="p${id}"${on.map(({ attribute, stops }) => ` ${attribute}={(e) => { note(e);${stops ? ' e.stopPropagation();' : ''} }}`).join('')}>${parts.map(html).join('')}</div>`;

const PAGES = 40;
describe('the same handlers in the same order as listeners of the browser', () => {
  const g = globalThis as any, trees = Array.from({ length: PAGES }, (_, i) => makeParts(numbers(i + 1)));
  let fx: Fixture, log: string[] = [];
  const note = (event: Event) => { log.push(`${(event.currentTarget as Element).id} ${event.type} at ${(event.target as Element).id}`); };
  beforeAll(async () => {
    g.noteEvent = note;
    fx = await buildFixture({
      'src/note.js': 'export const note = (event) => globalThis.noteEvent(event);',
      ...Object.fromEntries(trees.map(({ root }, i) => [`src/pages/e${i}.soku`, `<script>import { note } from '../note.js';</script>\n<main>${html(root)}</main>`])),
    });
  }, 30_000);
  afterAll(() => { delete g.noteEvent; fx?.cleanup(); });

  test.each(trees.map((_, i) => i))('page %i', async (i) => {
    const { all } = trees[i]!;
    expect((await fx.hydrate(`e${i}`)).errors).toEqual([]);
    const main = $('main')!, copy = main.cloneNode(true) as HTMLElement;
    for (const el of copy.querySelectorAll('div')) for (const name of el.getAttributeNames()) if (name !== 'id') el.removeAttribute(name);
    for (const { id, on } of all) for (const { type, stops } of on) copy.querySelector(`#p${id}`)!.addEventListener(type, (event) => { note(event); if (stops) event.stopPropagation(); });
    const ours: string[][] = [], theirs: string[][] = [];
    const send = (root: Element, into: string[][]) => {
      for (const { id } of all) for (const [, type, bubbles] of EVENTS) for (const kind of bubbles === 'both' ? [true, false] : [bubbles]) {
        log = [];
        root.querySelector(`#p${id}`)!.dispatchEvent(new CustomEvent(type, { bubbles: kind }));
        if (log.length) into.push([`${type} ${kind} on p${id}`, ...log]);
      }
    };
    send(main, ours);
    main.replaceWith(copy);
    send(copy, theirs);
    expect(ours).toEqual(theirs);
    expect(ours.length).toBeGreaterThan(5);
  });
});

test('in a row and in a component, an event that does not bubble runs the handler of its own element', async () => {
  const fx = await buildFixture({
    'src/Clip.soku': '<video class="clip" onEnded={props.onEnded}></video>',
    'src/pages/index.soku': `<script>
  import Clip from '../Clip.soku';
  const clips = ['a', 'b', 'c'];
  let seen = '', isOpen = true;
</script>
<main onEnded={() => { seen += '!'; }}><List each={clips} as="clip"><Clip onEnded={() => { seen += clip; }} /></List>
<dialog if={isOpen} onClose={() => { isOpen = false; }}>hi</dialog><p>{seen}</p></main>`,
  });
  try {
    expect((await fx.hydrate()).errors).toEqual([]);
    for (const i of [1, 2, 1]) document.querySelectorAll('.clip')[i]!.dispatchEvent(new Event('ended'));
    expect($('p')!.textContent).toBe('bcb');
    $('dialog')!.dispatchEvent(new Event('close'));
    expect($('dialog')).toBeNull();
  } finally { fx.cleanup(); }
});
