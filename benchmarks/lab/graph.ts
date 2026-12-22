import * as N from './src/core2.js'; import * as A from 'alien-signals';
const O=await import('../../packages/sokudo/src/runtime/core.ts');
const libs:any={ today:O, prototype:N, alien:{ createSignal:(v:any)=>{const s=A.signal(v);return [()=>s(),(x:any)=>s(x)]}, createMemo:(f:any)=>A.computed(f), createEffect:(f:any)=>A.effect(f)} };
const T:any={
 'create 10k signal+effect':(L:any)=>{ return ()=>{for(let i=0;i<10000;i++){const [g]=L.createSignal(i);L.createEffect(()=>{g()})}} },
 '1 signal, 1000 effects':(L:any)=>{const [g,s]=L.createSignal(0);for(let i=0;i<1000;i++)L.createEffect(()=>{g()});let k=0;return ()=>{for(let i=0;i<20;i++)s(++k)}},
 'chain of 50 memos':(L:any)=>{const [g,s]=L.createSignal(0);let m=g;for(let i=0;i<50;i++){const p=m;m=L.createMemo(()=>p()+1)}L.createEffect(()=>{m()});let k=0;return ()=>{for(let i=0;i<300;i++)s(++k)}},
 'diamond, 10 wide':(L:any)=>{const [g,s]=L.createSignal(0);const ms=Array.from({length:10},(_,i)=>L.createMemo(()=>g()+i));L.createEffect(()=>{let t=0;for(const m of ms)t+=m()});let k=0;return ()=>{for(let i=0;i<1000;i++)s(++k)}},
};
for(const t in T){let row=t.padEnd(28);for(const l in libs){const f=T[t](libs[l]);for(let i=0;i<15;i++)f();const a=[];for(let i=0;i<25;i++){const c=process.cpuUsage();f();const d=process.cpuUsage(c);a.push((d.user+d.system)/1000)}a.sort((x,y)=>x-y);row+=(l+' '+a[6].toFixed(2)).padStart(18)}console.log(row)}
let runs=0;const [g,s]=O.createSignal(0);const ms=Array.from({length:10},(_,i)=>O.createMemo(()=>g()+i));O.createEffect(()=>{runs++;for(const m of ms)m()});runs=0;s(1);console.log('today: effect runs for one write through a 10-wide diamond =',runs);
try{O.createSelector(0 as any);console.log('selector ok')}catch(e:any){console.log('createSelector(value) ->',e.message)}
