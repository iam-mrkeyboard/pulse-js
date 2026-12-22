import { start } from './bench.js';
const h=document.createElement('div');h.className='table';document.body.append(h);
const t=document.createElement('template');t.innerHTML=`<div class="row"><span class="c1"> </span><span class="c2"><a data-on-click="b:3"> </a></span><span class="c1"><a data-on-click="b:5"><i class="x" aria-hidden="true"></i></a></span><span class="c3"></span></div>`;
let rows=[],map=new Map(),sel=null;
const mk=(o)=>{const n=t.content.firstChild.cloneNode(true),a=n.firstChild,b=a.nextSibling.firstChild;a.firstChild.data=o.id;const x=b.firstChild;x.data=o.label;const e={n,x,o};map.set(o.id,e);return e};
let cur=[];
function setRows(d){ if(!d.length){h.textContent='';map=new Map();rows=d;cur=[];return}
 const nm=new Map(),nx=[];let any=false;for(const o of d){let e=map.get(o.id);if(e){any=true;if(e.o!==o){e.x.data=o.label;e.o=o}}nm.set(o.id,e||null);nx.push(e)}
 if(!any)h.textContent='';else for(const e of cur)if(!nm.has(e.o.id))e.n.remove();
 map=new Map();const f=document.createDocumentFragment();
 if(!any){for(let i=0;i<d.length;i++){nx[i]=mk(d[i]);f.append(nx[i].n)}h.append(f)}
 else{let ref=null;for(let i=d.length;i--;){const e=nx[i]||(nx[i]=mk(d[i]));map.set(d[i].id,e);if(e.n.parentNode!==h||e.n.nextSibling!==ref)h.insertBefore(e.n,ref);ref=e.n}}
 cur=nx;rows=d}
start({rows:()=>rows,setRows,select(i){if(sel&&map.get(sel))map.get(sel).n.className='row';sel=i;const e=map.get(i);if(e)e.n.className='row danger'}});
