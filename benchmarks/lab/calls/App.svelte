<script>
  import { flushSync } from 'svelte'; let rows = $state.raw([]), selected = $state(0), tick = $state(0);
  window.app = { rows: () => rows, setRows: (r) => { rows = r; }, select: (v) => { selected = v; }, tick: (v) => { tick = v; }, flush: () => flushSync() };
</script>
<div class="table">{#each rows as row (row.id)}<div class={selected === row.id ? 'row danger' : 'row'}><span class="c2">{row.label}</span><span class="c3">{fmt(row.body)}</span><span class="c4">{row.n + tick}</span></div>{/each}</div>
