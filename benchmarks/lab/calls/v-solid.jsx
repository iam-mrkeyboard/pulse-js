import './fmt.js'; import { createSignal, createSelector, For, batch } from 'solid-js'; import { render } from 'solid-js/web'; import { start } from './bench.js';
const [rows, setRows] = createSignal([]), [selected, select] = createSignal(0), [tick, setTick] = createSignal(0), isSelected = createSelector(selected);
render(() => <div class="table"><For each={rows()}>{(r) => <div class={isSelected(r.id) ? 'row danger' : 'row'}><span class="c2">{r.label()}</span><span class="c3">{fmt(r.body)}</span><span class="c4">{r.n + tick()}</span></div>}</For></div>, document.body);
start({ rows, setRows, select, tick: setTick, batch, sig: createSignal });
