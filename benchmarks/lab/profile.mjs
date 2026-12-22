// Self and inclusive time per function for one batch: node profile.mjs <variant> <batch>
import puppeteer from 'puppeteer-core';
const [,,v,k]=process.argv; const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']});
const p=await b.newPage(); await p.goto('file://'+import.meta.dirname+'/out/'+v+'.html'); const c=await p.createCDPSession(); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval',{interval:200});
for(let i=0;i<2;i++){await p.evaluate(k=>prep(k),k);await p.evaluate(k=>go(k),k)} await p.evaluate(k=>prep(k),k); await c.send('Profiler.start'); await p.evaluate(k=>go(k),k); const {profile:f}=await c.send('Profiler.stop'); await b.close();
const N=new Map(f.nodes.map(n=>[n.id,n])), par=new Map(); f.nodes.forEach(n=>(n.children||[]).forEach(x=>par.set(x,n.id))); const self={},inc={}; let tot=0; const name=n=>n.callFrame.functionName||'(anonymous:'+n.callFrame.lineNumber+')';
f.samples.forEach((id,i)=>{const d=f.timeDeltas[i];if(['(idle)','(program)','(root)'].includes(name(N.get(id))))return;tot+=d;const s=name(N.get(id));self[s]=(self[s]||0)+d;const seen=new Set();for(let x=id;x;x=par.get(x))seen.add(name(N.get(x)));for(const s of seen)inc[s]=(inc[s]||0)+d});
for(const [t,o] of [['self',self],['inclusive',inc]])console.log(t,Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,16).map(([n,d])=>n+' '+(d/tot*100).toFixed(0)+'%').join(', '));
