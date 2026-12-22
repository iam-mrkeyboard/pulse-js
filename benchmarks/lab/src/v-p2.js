// New core, current and List; only the row code is compiled directly.
import { createSignal, createEffect, createSelector, batch } from 'sokudo/runtime'; import { List } from 'sokudo/runtime/list'; import { start } from './bench.js';
const h=document.createElement('div');h.className='table';document.body.append(h);
const t=document.createElement('template');t.innerHTML=`<div class="row"><span class="c1"> </span><span class="c2"><a data-on-click="b:3"> </a></span><span class="c1"><a data-on-click="b:5"><i class="x" aria-hidden="true"></i></a></span><span class="c3"></span></div>`;const tpl=t.content.firstChild;
const [rows,setRows]=createSignal([]),[selected,setSelected]=createSignal(0),isSelected=createSelector(()=>selected());
List({host:h,each:()=>rows(),key:(r)=>r.id,children:(row,i)=>{const n=tpl.cloneNode(true),a=n.firstChild,b=a.nextSibling,x=a.firstChild,y=b.firstChild.firstChild;n.__pctx={t:'b',v:row,i};
createEffect(()=>{n.className=isSelected(row.id)?'row danger':'row'});createEffect(()=>{x.data=row.id});createEffect(()=>{y.data=row.label});return n}});
start({rows,setRows,select:setSelected,batch});
