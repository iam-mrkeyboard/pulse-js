import puppeteer from 'puppeteer-core'; import { writeFileSync, readFileSync } from 'node:fs';
const vs=process.argv[2].split(','), rounds=+process.argv[3], res={}, t00=Date.now();
const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']});
const bc=await b.target().createCDPSession(); const pids=async()=>(await bc.send('SystemInfo.getProcessInfo')).processInfo.filter(x=>x.type==='renderer').map(x=>x.id); const rd=(ids)=>new Map(ids.map(i=>{try{return [i,+readFileSync(`/proc/${i}/task/${i}/schedstat`,'utf8').split(' ')[0]/1e6]}catch{return [i,0]}}));
for(let r=0;r<rounds;r++) for(const v of (r%2?[...vs].reverse():vs)){
  const p=await b.newPage(); p.on('pageerror',e=>console.log(v,'ERR',e.message)); await p.goto('file://'+import.meta.dirname+'/out/'+v+'.html');
  const ids=await pids();
  for(const k of await p.evaluate(()=>window.batches)){
    for(let w=0;w<3;w++){ await p.evaluate(k=>prep(k),k); const a=rd(ids); const n=await p.evaluate(k=>go(k),k); const z=rd(ids); const d=Math.max(...ids.map(i=>z.get(i)-a.get(i)))/n; if(w) ((res[v]??={})[k]??=[]).push(d); }
  }
  await p.close();
}
await b.close();
const med=a=>a.slice().sort((x,y)=>x-y)[a.length>>1], min=a=>Math.min(...a);
writeFileSync(import.meta.dirname+'/out/'+(process.argv[4]||'cpu')+'.json',JSON.stringify(res));
for(const [n,f] of [['min',min],['median',med]]){console.log('\nCPU ms per op, '+n+' of '+rounds*2+'\n'+''.padEnd(13)+vs.map(v=>v.padStart(9)).join(''));for(const k of Object.keys(res[vs[0]]))console.log(k.padEnd(13)+vs.map(v=>f(res[v][k]).toFixed(3).padStart(9)).join(''))}
console.log('wall',(Date.now()-t00)/1000);
