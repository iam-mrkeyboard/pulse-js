import { createSignal, createSelector, For, batch } from 'solid-js'; import { render } from 'solid-js/web'; import { start } from './bench.js';
const [rows,setRows]=createSignal([]),[selected,setSelected]=createSignal(0),isSelected=createSelector(selected);
render(()=><div class="table"><For each={rows()}>{(row)=>{const id=row.id;return <div class={isSelected(id)?'row danger':'row'}><span class="c1" textContent={id}/><span class="c2"><a onClick={[setSelected,id]} textContent={row.label()}/></span><span class="c1"><a onClick={()=>setRows(rows().filter(r=>r.id!==id))}><i class="x" aria-hidden="true"/></a></span><span class="c3"/></div>}}</For></div>,document.body);
start({rows,setRows,select:setSelected,batch,sig:createSignal});
