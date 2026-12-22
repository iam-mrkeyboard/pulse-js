import { createSignal, For, Show, batch } from 'solid-js'; import { render } from 'solid-js/web'; import { start } from './bench.js';
const Badge = (props) => { const [n, setN] = createSignal(0); return <b class="badge"><i>{props.text}</i><button onClick={() => setN(n() + 1)}>{n()}</button></b>; };
const [rows, setRows] = createSignal([]);
render(() => <div class="table"><For each={rows()}>{(r) => <div class="row"><span class="c1">{r.id}</span><span class="c2">{r.label()}</span><Badge text={r.label()} /><Show when={r.open()}><div class="more"><em>{r.note}</em><For each={r.tags()}>{(t) => <u>{t.t}</u>}</For></div></Show></div>}</For></div>, document.body);
start({ rows, setRows, batch, sig: createSignal });
