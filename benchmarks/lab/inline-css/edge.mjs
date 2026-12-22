// Edge cases (tampering, double policies), header size and HTML weight.
import puppeteer from 'puppeteer-core'; import { serve, pages, hash } from './serve.mjs';
const all = pages(), b = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', args: ['--no-sandbox'] });
const shot = async (p, url) => { p.v = []; await p.goto(url, { waitUntil: 'load' }); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)))); await p.evaluate(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 0; })); return { img: Buffer.from(await p.screenshot({ fullPage: true })).toString('base64'), v: p.v.slice(), sheets: await p.evaluate(() => document.styleSheets.length) }; };
const page = async () => { const p = await b.newPage(); await p.setViewport({ width: 1100, height: 800 }); await p.exposeFunction('__v', (t) => p.v.push(t)); await p.evaluateOnNewDocument(() => document.addEventListener('securitypolicyviolation', (e) => __v(e.violatedDirective + ' ' + e.blockedURI))); return p; };
const link = await serve('link'), S = { inline: await serve('inline') };
const p = await page(), applied = () => p.evaluate(() => { const s = document.querySelector('style'); return !!s?.sheet?.cssRules.length; });
for (const [name, v, o] of [['normal', 'inline', {}], ['CSS changed after build', 'inline', { tamper: true }], ['hash in page, strict header also sent', 'meta+header', {}]]) { const s = await serve(v, o); const r = await shot(p, s.origin + '/'); console.log(name.padEnd(38), 'styles applied:', await applied(), ' violations:', r.v.length); s.close(); }
const one = "default-src 'self'; style-src 'self' " + all.map((u) => hash(S.inline.html(u).body.match(/<style>([^]*?)<\/style>/)[1])).join(' ');
console.log('one header listing every page hash:', one.length, 'bytes for', all.length, 'pages');
const kb = (f) => (all.reduce((n, u) => n + f(u), 0) / all.length).toFixed(0);
console.log('average HTML gzip: linked', kb((u) => link.html(u).gz.length), ' inline', kb((u) => S.inline.html(u).gz.length), '| CSS file', kb((u) => link.html(link.html(u).body.match(/stylesheet" href="([^"]+)/)[1]).gz.length));
await b.close();
