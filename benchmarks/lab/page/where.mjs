// Where an interaction's time goes: script against style, layout and paint. node page/where.mjs <variant>
import puppeteer from 'puppeteer-core'; import { readFileSync } from 'node:fs'; import http from 'node:http'; const O=import.meta.dirname+'/../out';
const s=http.createServer((q,r)=>{try{const f=readFileSync(O+q.url);r.writeHead(200,{'content-type':q.url.endsWith('.js')?'text/javascript':q.url.endsWith('.css')?'text/css':'text/html'});r.end(f)}catch{r.writeHead(204);r.end()}}).listen(0,'127.0.0.1');await new Promise(r=>s.on('listening',r));
const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']}); const wait=ms=>new Promise(r=>setTimeout(r,ms));
for(const v of process.argv[2].split(',')){const p=await b.newPage();await p.setViewport({width:412,height:823,deviceScaleFactor:1.75});await p.goto(`http://127.0.0.1:${s.address().port}/page-${v}.html`);await p.waitForFunction(()=>performance.getEntriesByName('ready').length);await p.focus('.q');const c=await p.createCDPSession();await c.send('Performance.enable');
const g=async()=>Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value*1000]));const o={};
for(const [n,f] of [['type',()=>p.keyboard.type('m')],['delete',()=>p.keyboard.press('Backspace')]]){const L=[];for(let i=0;i<9;i++){const other=n==='type'?()=>p.keyboard.press('Backspace'):()=>p.keyboard.type('m');if(n==='delete'&&!i)await other();await wait(60);const a=await g();await f();await wait(120);const z=await g();L.push(['ScriptDuration','RecalcStyleDuration','LayoutDuration','TaskDuration'].map(k=>z[k]-a[k]));await other();await wait(60)}
o[n]=[0,1,2,3].map(i=>L.map(x=>x[i]).sort((x,y)=>x-y)[4].toFixed(1))}
console.log(v.padEnd(7),'script/style/layout/all tasks ms',JSON.stringify(o));await p.close()}
await b.close();s.close();
