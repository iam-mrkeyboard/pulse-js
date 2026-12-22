import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']});
for(const v of process.argv[2].split(',')){const p=await b.newPage();await p.goto('file://'+import.meta.dirname+'/out/'+v+'.html');const c=await p.createCDPSession();
const h=async()=>{for(let i=0;i<3;i++)await c.send('HeapProfiler.collectGarbage');return (await c.send('Runtime.getHeapUsage')).usedSize};
const o=[];for(let i=0;i<3;i++){await p.evaluate(()=>{fill(1000);clearRows()});const a=await h();await p.evaluate(()=>fill(1000));o.push(Math.round((await h()-a)/1000))}
await p.evaluate(()=>clearRows());const base=await h();await p.evaluate(()=>{for(let i=0;i<30;i++){fill(1000);clearRows()}});console.log(v.padEnd(8),'bytes/row',o.sort((x,y)=>x-y)[1],' growth after 30k rows created+cleared: '+Math.round((await h()-base)/1024)+' KB');await p.close()}
await b.close();
