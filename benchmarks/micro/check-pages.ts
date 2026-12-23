/**
 * Opens every page of the docs site and examples/counter in Chrome and clicks every button.
 * Build first (`bun run build`), then:
 *
 *   bun benchmarks/micro/check-pages.ts production   the built site, with `default-src 'self'`
 *   bun benchmarks/micro/check-pages.ts dev          `sokudo dev`, with the same policy, compared with the built site
 *
 * A page fails on a console error or warning, an exception, a missing file, a CSP violation, an empty
 * page, text that changes when the page hydrates, something axe finds that keeps people out (WCAG 2.2 AA),
 * or (dev) a picture that differs from the built page.
 */
import path from 'node:path';
import axe from 'axe-core';
import puppeteer, { type Browser, type Page } from 'puppeteer';

const mode = process.argv[2] === 'dev' ? 'dev' : 'production';
const root = path.join(import.meta.dir, '../..'), wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Only the tab in front is drawn, so each worker has a browser of its own. */
const browsers = await Promise.all([1, 2].map(() => puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', headless: true })));
const text = (page: Page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim());
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
let failures = 0;

function serve(dist: string) {
  return Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      let name = decodeURIComponent(new URL(request.url).pathname);
      if (name.endsWith('/')) name += 'index.html';
      let file = Bun.file(dist + name);
      if (!(await file.exists())) file = Bun.file(`${dist}${name}/index.html`);
      if (!(await file.exists())) return new Response('Not found', { status: 404 });
      return new Response(file, { headers: { 'Content-Security-Policy': "default-src 'self'" } });
    },
  });
}

async function startDev(cwd: string) {
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() }), port = probe.port;
  await probe.stop(true);
  const child = Bun.spawn(['bun', path.join(root, 'packages/sokudo/bin/sokudo.js'), 'dev', '--port', String(port)], { cwd, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)) return { origin: `http://localhost:${port}`, stop: () => child.kill() };
    await wait(100);
  }
  child.kill();
  throw new Error(`sokudo dev did not start in ${cwd}`);
}

/** How many pixels differ between two pictures, or -1 when the sizes do. */
async function difference(browser: Browser, a: string, b: string): Promise<number> {
  if (a === b) return 0;
  const page = await browser.newPage();
  const count = await page.evaluate(async (...sources) => {
    const [x, y] = await Promise.all(sources.map(async (source) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    }));
    if (x.width !== y.width || x.height !== y.height) return -1;
    let n = 0;
    for (let i = 0; i < x.data.length; i += 4) if (Math.max(...[0, 1, 2].map((k) => Math.abs(x.data[i + k] - y.data[i + k]))) > 8) n++;
    return n;
  }, a, b);
  await page.close();
  return count;
}

for (const app of ['apps/docs', 'examples/counter']) {
  const dist = path.join(root, app, 'dist'), built = serve(dist);
  const dev = mode === 'dev' ? await startDev(path.join(root, app)) : null;
  const builtOrigin = `http://127.0.0.1:${built.port}`, origin = dev?.origin ?? builtOrigin;
  const urls = [...new Bun.Glob('**/index.html').scanSync(dist)].map((file) => `/${file.replace(/\/?index\.html$/, '')}`).sort();
  const total = { interactive: 0, clicks: 0, changes: 0 }, still: string[] = [];

  const check = async (browser: Browser, url: string) => {
    const problems: string[] = [], page = await browser.newPage();
    await page.setViewport({ width: 1100, height: 900 });
    page.on('console', (message) => { if (['error', 'warn'].includes(message.type()) && !message.location().url?.endsWith('/favicon.ico')) problems.push(`${message.type()}: ${message.text()}`); });
    page.on('pageerror', (error) => problems.push(`exception: ${(error as Error).message}`));
    page.on('response', (response) => { if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) problems.push(`${response.status()} ${new URL(response.url()).pathname}`); });
    await page.evaluateOnNewDocument(() => {
      (window as any).__csp = [];
      document.addEventListener('securitypolicyviolation', (event) => (window as any).__csp.push(`${event.violatedDirective} ${event.blockedURI}`));
    });
    if (dev) {
      // The dev server sends no policy, so add the one it promises to work with.
      const session = await page.createCDPSession();
      await session.send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Response' }] });
      session.on('Fetch.requestPaused', ({ requestId, responseHeaders = [], responseStatusCode = 200 }) => {
        session.send('Fetch.continueResponse', { requestId, responseCode: responseStatusCode, responseHeaders: [...responseHeaders, { name: 'Content-Security-Policy', value: "default-src 'self'; connect-src 'self' ws:" }] }).catch(() => {});
      });
    }
    await page.goto(origin + url, { waitUntil: 'networkidle2', timeout: 20000 });
    const shown = await text(page);
    if (shown.length < 40) problems.push('almost empty page');

    // Fields without a label, buttons without a name, too little contrast.
    await page.evaluate(axe.source);
    const { violations } = await page.evaluate((tags) => (window as any).axe.run(document, { runOnly: tags, resultTypes: ['violations'] }), WCAG) as axe.AxeResults;
    for (const { id, help, nodes } of violations) problems.push(`${id}: ${help}\n${nodes.map((node) => `    ${node.html.slice(0, 120)}`).join('\n')}`);

    const plain = await browser.newPage();
    await plain.setViewport({ width: 1100, height: 900 });
    await plain.setJavaScriptEnabled(false);
    await plain.goto(builtOrigin + url);
    if ((await text(plain)) !== shown) problems.push('the text is not the text of the built HTML');
    if (dev) {
      const shoot = async (target: Page) => {
        await target.bringToFront();
        await target.evaluate(() => document.getAnimations().forEach((animation) => { animation.pause(); animation.currentTime = 0; }));
        return (await target.screenshot({ encoding: 'base64' })) as string;
      };
      const pixels = await difference(browser, await shoot(plain), await shoot(page));
      if (pixels) problems.push(pixels < 0 ? 'the picture has another size than the built page' : `${pixels} pixels differ from the built page`);
    }
    await plain.close();

    if (/<script[^>]+src=/.test(await Bun.file(path.join(dist, url, 'index.html')).text())) {
      total.interactive++;
      const buttons = await page.$$eval('button', (list) => list.length);
      for (let i = 0; i < buttons; i++) {
        const before = await page.evaluate(() => document.body.innerHTML);
        const clicked = await page.evaluate((n) => {
          const button = document.querySelectorAll('button')[n];
          if (!button || button.disabled) return false;
          button.click();
          return true;
        }, i);
        if (!clicked) continue;
        await wait(30);
        total.clicks++;
        if (before !== (await page.evaluate(() => document.body.innerHTML))) total.changes++;
        else still.push(`${url} "${await page.evaluate((n) => document.querySelectorAll('button')[n]?.innerText.trim(), i)}"`);
      }
    }
    for (const violation of await page.evaluate(() => (window as any).__csp)) problems.push(`CSP: ${violation}`);
    await page.close();
    if (problems.length) {
      failures++;
      console.log(`${app} ${url}\n  ${[...new Set(problems)].join('\n  ')}`);
    }
  };

  const queue = [...urls];
  await Promise.all(browsers.map(async (browser) => { for (let url = queue.shift(); url !== undefined; url = queue.shift()) await check(browser, url); }));
  console.log(`${app}, ${mode}: ${urls.length} pages, ${total.interactive} with JavaScript, ${total.clicks} buttons clicked, ${total.changes} of them changed the page`);
  if (still.length) console.log(`  No change after: ${still.join(', ')}`);
  dev?.stop();
  await built.stop(true);
}
await Promise.all(browsers.map((browser) => browser.close()));
console.log(failures ? `${failures} pages with problems` : 'No problems');
process.exit(failures ? 1 : 0);
