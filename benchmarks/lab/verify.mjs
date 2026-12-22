import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({headless:true,executablePath:process.env.CHROME||'/usr/bin/google-chrome-stable',args:['--no-sandbox']});
for(const v of process.argv[2].split(',')){const p=await b.newPage();p.on('pageerror',e=>console.log(v,'ERR',e.message));await p.goto('file://'+import.meta.dirname+'/out/'+v+'.html');console.log(v,JSON.stringify(await p.evaluate(()=>window.verify())));await p.close()}
await b.close();