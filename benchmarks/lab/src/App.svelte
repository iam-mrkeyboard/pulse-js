<script>
  import { flushSync } from 'svelte'; import { start } from './bench.js';
  let rows=$state.raw([]), selected=$state.raw(0);
  $effect(()=>{ });
  window.app={rows:()=>rows,setRows:(r)=>{rows=r},select:(i)=>{selected=i},flush:()=>flushSync()};
</script>
<div class="table">{#each rows as row (row.id)}<div class={selected===row.id?'row danger':'row'}><span class="c1">{row.id}</span><span class="c2"><a onclick={()=>selected=row.id}>{row.label}</a></span><span class="c1"><a onclick={()=>rows=rows.filter(r=>r.id!==row.id)}><i class="x" aria-hidden="true"></i></a></span><span class="c3"></span></div>{/each}</div>
