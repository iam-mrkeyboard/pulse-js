import { createSignal, createRoot, createSelector, batch, rowEffect, rerun, dispose } from './core2.js'; import { list } from './list2.js'; import { start } from './bench.js';
const h=document.createElement('div');h.className='table';document.body.append(h);
const t=document.createElement('template');t.innerHTML=`<div class="row"><span class="c1"> </span><span class="c2"><a data-on-click="b:3"> </a></span><span class="c1"><a data-on-click="b:5"><i class="x" aria-hidden="true"></i></a></span><span class="c3"></span></div>`;const tpl=t.content.firstChild;
const [rows,setRows]=createSignal([]),[selected,setSelected]=createSignal(0),isSelected=createSelector(()=>selected());
class Row{constructor(row,i){this.item=row;this.i=i;const n=this.node=tpl.cloneNode(true),a=n.firstChild,x=a.firstChild,y=a.nextSibling.firstChild.firstChild;n.$r=this;let p,q,s;
this.fx=rowEffect(()=>{const row=this.item;let v;(v=isSelected(row.id)?'row danger':'row')!==p&&(n.className=p=v);(v=row.id)!==q&&(x.data=q=v);(v=row.label())!==s&&(y.data=s=v)})}
set(row){this.item=row;rerun(this.fx)} dispose(){dispose(this.fx)}}
list(h,()=>rows(),(r)=>r.id,(row,i)=>new Row(row,i));
start({rows,setRows,select:setSelected,batch,sig:createSignal,});
