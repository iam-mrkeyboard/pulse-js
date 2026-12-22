<script>
  import { flushSync } from 'svelte'; import Badge from './Badge.svelte';
  let rows = $state.raw([]); window.app = { rows: () => rows, setRows: (r) => { rows = r; }, flush: () => flushSync() };
</script>
<div class="table">{#each rows as row (row.id)}<div class="row"><span class="c1">{row.id}</span><span class="c2">{row.label}</span><Badge text={row.label} />{#if row.open}<div class="more"><em>{row.note}</em>{#each row.tags as tag (tag.id)}<u>{tag.t}</u>{/each}</div>{/if}</div>{/each}</div>
