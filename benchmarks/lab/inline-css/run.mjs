// First visit to a page, then a click-like navigation to a second page with a warm cache. node inline-css/run.mjs <rounds> <latency ms> <kbps>
import puppeteer from 'puppeteer-core'; import { serve } from './serve.mjs';
const rounds = +(process.argv[2] || 4), latency = +(process.argv[3] || 562.5), kbps = +(process.argv[4] || 1474.56);
const visits = [['/', '/docs/components/'], ['/blog/', '/docs/'], ['/big/blog/', '/big/docs/']], vs = ['link', 'inline'], S = {}, res = {}; for (const v of vs) S[v] = await serve(v);
const b = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', args: ['--no-sandbox'] });
const read = async (p) => { await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length && window.__lcp, { timeout: 20000 }); await new Promise((r) => setTimeout(r, 150)); return p.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime, lcp: window.__lcp, cls: window.__cls })); };
for (let r = 0; r < rounds; r++) for (const [i, [a, z]] of visits.entries()) for (const v of (r + i) % 2 ? [...vs].reverse() : vs) {
  const x = await b.createBrowserContext(), p = await x.newPage(); await p.setViewport({ width: 412, height: 823, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });
  const c = await p.createCDPSession(); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: kbps * 125, uploadThroughput: 675 * 125 }); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await p.evaluateOnNewDocument(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
  for (const [k, u] of [['first visit ' + a, a], ['then go to ' + z, z], ['return to ' + a, a]]) { await p.goto(S[v].origin + u, { waitUntil: 'load' }); const m = await read(p); (((res[k] ??= {})[v] ??= []).push(m)); }
  await x.close();
}
await b.close(); const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(`latency ${latency} ms, ${kbps} kbps, median of ${rounds}\n${''.padEnd(34)}FCP link  FCP inline   saved   LCP link  LCP inline   CLS link/inline`);
for (const k in res) { const g = (v, m) => med(res[k][v].map((x) => x[m])); console.log(k.padEnd(34) + [g('link', 'fcp'), g('inline', 'fcp'), g('link', 'fcp') - g('inline', 'fcp'), g('link', 'lcp'), g('inline', 'lcp')].map((n) => n.toFixed(0).padStart(8)).join('   ') + '   ' + g('link', 'cls').toFixed(3) + '/' + g('inline', 'cls').toFixed(3)); }
