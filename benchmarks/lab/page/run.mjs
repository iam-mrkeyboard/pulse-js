// Slow phone: 412 px wide, CPU 4x slower, slow 4G (Lighthouse DevTools values). node page/run.mjs [rounds] [cpu slowdown]
import puppeteer from 'puppeteer-core'; import http from 'node:http'; import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const O=import.meta.dirname+'/../out', rounds=+(process.argv[2]||3), slow=+(process.argv[3]||4), vs=(process.argv[4]||'cur,proto,solid,svelte').split(','), base=vs[0], cache={};
const s=http.createServer((q,r)=>{const u=q.url==='/favicon.ico'?null:q.url;try{const f=cache[u]??=gzipSync(readFileSync(O+u));r.writeHead(200,{'content-encoding':'gzip','cache-control':'no-store','content-type':u.endsWith('.js')?'text/javascript':u.endsWith('.css')?'text/css':'text/html; charset=utf-8'});r.end(f)}catch{r.writeHead(204);r.end()}}).listen(0,'127.0.0.1');await new Promise(r=>s.on('listening',r));
const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']}), res={}, text={}; const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
for(let r=0;r<rounds;r++)for(const v of r%2?[...vs].reverse():vs){
  const x=await b.createBrowserContext(), p=await x.newPage(); p.on('pageerror',e=>console.log(v,'ERR',e.message)); p.on('console',m=>['error','warn'].includes(m.type())&&console.log(v,m.text().slice(0,200)));
  await p.setViewport({width:412,height:823,deviceScaleFactor:1.75,isMobile:true,hasTouch:true});
  const c=await p.createCDPSession(); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions',{offline:false,latency:562.5,downloadThroughput:1474.56*125,uploadThroughput:675*125}); await c.send('Emulation.setCPUThrottlingRate',{rate:slow});
  await p.evaluateOnNewDocument(()=>{window.__m={lt:[],ev:[]};new PerformanceObserver(l=>{for(const e of l.getEntries())__m.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())__m.lt.push(e.duration)}).observe({type:'longtask',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.interactionId)__m.ev.push(e.duration)}).observe({type:'event',durationThreshold:16,buffered:true})});
  await p.goto(`http://127.0.0.1:${s.address().port}/page-${v}.html`,{waitUntil:'load'}); await p.waitForFunction(()=>performance.getEntriesByName('ready').length,{timeout:30000}); await wait(250);
  const m=await p.evaluate(()=>({FCP:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,LCP:__m.lcp,ready:performance.getEntriesByName('ready')[0].startTime,'long tasks over 50':__m.lt.reduce((a,d)=>a+Math.max(0,d-50),0)}));
  if(!r){const t=await p.evaluate(()=>document.querySelector('main').textContent.replace(/\s+/g,''));text[v]=t}
  const inter=async(f)=>{await p.evaluate(()=>{__m.ev.length=0});await f();await wait(350);return p.evaluate(()=>Math.max(0,...__m.ev))};
  await p.evaluate(()=>document.querySelector('.q').scrollIntoView());await wait(100);
  await p.focus('.q'); m['type a letter (300 to 126 cards)']=await inter(()=>p.keyboard.type('m')); const n=await p.$$eval('.card',e=>e.length);
  m['delete it (back to 300)']=await inter(()=>p.keyboard.press('Backspace')); const n2=await p.$$eval('.card',e=>e.length);
  m['tap Add']=await inter(()=>p.tap('.add')); const st=await p.evaluate(()=>[document.querySelector('.count').textContent,document.querySelector('.add').textContent,document.querySelectorAll('.in').length].join());
  if(!r)console.log(v,'cards',n,n2,'state',st);
  for(const k in m)((res[v]??={})[k]??=[]).push(m[k]); await x.close();
}
await b.close();s.close(); for(const v of vs)if(text[v]!==text[base])console.log('TEXT DIFFERS',v,text[v].length,text[base].length);
const med=a=>a.slice().sort((x,y)=>x-y)[a.length>>1]; writeFileSync(O+'/page.json',JSON.stringify(res));
console.log('\nmedian ms of '+rounds+' loads, CPU '+slow+'x slower\n'+''.padEnd(34)+vs.map(v=>v.padStart(13)).join('')); for(const k of Object.keys(res[base]))console.log(k.padEnd(34)+vs.map(v=>med(res[v][k]).toFixed(0).padStart(13)).join('')+'   range '+vs.map(v=>Math.min(...res[v][k]).toFixed(0)+'-'+Math.max(...res[v][k]).toFixed(0)).join(' | '));
