/** optimization.inlineCSS: page CSS in the HTML, allowed by hash, with a matching header. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildFixture, $, type Fixture } from './helpers/fixture';
import { DEFAULT_INLINE_MAX, HEADERS_MARKER, allowStyles, headersFile, keepLinkedReason } from '../src/bundler/inline-css';
import { createDefaultConfig } from '../src/bundler/types';
import { pageCsp } from '../src/cli/preview';

const files = {
  'src/pages/index.pulse': `<script>\n  const [n, setN] = createSignal(0);\n</script>\n<button class="go" style="margin: 1px" onClick={() => setN(n() + 1)}>{n}</button>\n<style>.go { color: green; }</style>\n`,
  'src/pages/about.pulse': `<p class="a">about</p>\n<style>.a { color: red; }\r\n.a::after { content: "é"; }</style>\n`,
  'src/pages/big.pulse': `<p class="b">big</p>\n<style>${Array.from({ length: 80 }, (_, i) => `.b${i} { top: ${i}px; }`).join('\n')}</style>\n`,
  'src/pages/img.pulse': `<p class="i">img</p>\n<style>.i { background: url(bg.png); }</style>\n`,
};
const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const block = (html: string) => html.match(/<style>([^]*?)<\/style>/)?.[1];
const read = (fx: Fixture, f: string) => fs.readFileSync(path.join(fx.dist, f), 'utf8');
const manifest = (fx: Fixture) => JSON.parse(read(fx, 'manifest.json'));

test('off by default: linked stylesheet, no _headers, no policy in the manifest', async () => {
  expect(createDefaultConfig().optimization.inlineCSS).toBe(false);
  const fx = await buildFixture(files);
  try {
    expect(fx.html()).toContain('<link rel="stylesheet"');
    expect(fx.html()).not.toContain('<style');
    expect(fs.existsSync(path.join(fx.dist, '_headers'))).toBe(false);
    expect(manifest(fx).pages[0].csp).toBeUndefined();
  } finally { fx.cleanup(); }
});

describe('build with inlineCSS', () => {
  let fx: Fixture;
  beforeAll(async () => { fx = await buildFixture(files, 'sokudo-inline-', { inlineCSS: { maxSize: 1500 } }); });
  afterAll(() => fx?.cleanup());

  test('small stylesheets are inlined and the recorded hash matches the bytes in the page', () => {
    const pages = manifest(fx).pages;
    for (const [route, page] of [['/', 'index'], ['/about', 'about']]) {
      const html = fx.html(page), css = block(html)!;
      expect(css).toContain('display:contents');
      expect(css).not.toContain('\r');
      expect(html).not.toContain('rel="stylesheet"');
      expect(html.indexOf('<style>')).toBeLessThan(html.indexOf('</head>'));
      const m = pages.find((p: any) => p.path === route);
      expect(m.styleHash).toBe(sha(css));
      expect(m.csp).toBe(`default-src 'self'; style-src 'self' ${sha(css)}`);
    }
    expect(fs.readdirSync(path.join(fx.dist, 'assets')).filter((f) => f.endsWith('.css')).map((f) => f.split('-')[1]).sort()).toEqual(['big', 'img']);
  });

  test('big stylesheets and relative URLs stay linked', () => {
    for (const page of ['big', 'img']) {
      expect(fx.html(page)).toContain('<link rel="stylesheet"');
      expect(block(fx.html(page))).toBeUndefined();
    }
  });

  test('_headers has one site-wide rule that allows every inlined block', () => {
    const lines = read(fx, '_headers').trimEnd().split('\n');
    expect(lines[0]).toBe(HEADERS_MARKER);
    expect(lines[1]).toBe('/*');
    expect(lines).toHaveLength(3);
    for (const page of ['index', 'about']) expect(lines[2]).toContain(sha(block(fx.html(page))!));
  });

  test('the page still hydrates', async () => {
    expect(await fx.hydrate()).toEqual({ errors: [], replaceWith: 0 });
    $('.go')!.click();
    expect($('.go')!.textContent).toBe('1');
  });

  test('a _headers file the user owns is never changed or deleted', async () => {
    const file = path.join(fx.dist, '_headers');
    fs.writeFileSync(file, '/*\n  X-Frame-Options: DENY\n');
    const result = await fx.rebuild();
    expect(read(fx, '_headers')).toBe('/*\n  X-Frame-Options: DENY\n');
    expect(result.warnings.map((w: any) => w.message).join()).toContain('_headers is yours');
    fx.config.optimization.inlineCSS = false;
    await fx.rebuild();
    expect(read(fx, '_headers')).toBe('/*\n  X-Frame-Options: DENY\n');
  });

  test('turning the option off removes the generated file; csp: false never writes one', async () => {
    const file = path.join(fx.dist, '_headers');
    fs.rmSync(file);
    fx.config.optimization.inlineCSS = true;
    await fx.rebuild();
    expect(fs.existsSync(file)).toBe(true);
    fx.config.optimization.inlineCSS = { csp: false };
    await fx.rebuild();
    expect(fs.existsSync(file)).toBe(false);
    const about = manifest(fx).pages.find((p: any) => p.path === '/about');
    expect(about.styleHash).toBe(sha(block(fx.html('about'))!));
    expect(about.csp).toBeUndefined();
    fx.config.optimization.inlineCSS = true;
    await fx.rebuild();
    fx.config.optimization.inlineCSS = false;
    await fx.rebuild();
    expect(fs.existsSync(file)).toBe(false);
    expect(fx.html('about')).toContain('<link rel="stylesheet"');
  });
});

test('allowStyles adds hashes without loosening the policy', () => {
  const h = "'sha256-x'";
  expect(allowStyles("default-src 'self'", [])).toBe("default-src 'self'");
  expect(allowStyles("default-src 'self'", [h])).toBe(`default-src 'self'; style-src 'self' ${h}`);
  expect(allowStyles("default-src 'none'; img-src *", [h])).toBe(`default-src 'none'; img-src *; style-src ${h}`);
  expect(allowStyles("default-src 'self'; style-src https://fonts.test", [h])).toBe(`default-src 'self'; style-src https://fonts.test ${h}`);
  expect(allowStyles("style-src 'self'; style-src-elem 'self'", [h])).toBe(`style-src 'self'; style-src-elem 'self' ${h}`);
  // A hash would turn 'unsafe-inline' off; styles are already allowed.
  expect(allowStyles("style-src 'self' 'unsafe-inline'", [h])).toBe("style-src 'self' 'unsafe-inline'");
  // Nothing restricts styles.
  expect(allowStyles("script-src 'self'", [h])).toBe("script-src 'self'");
});

test('keepLinkedReason', () => {
  const ok = (css: string) => expect(keepLinkedReason(css, DEFAULT_INLINE_MAX)).toBeNull();
  const no = (css: string) => expect(keepLinkedReason(css, DEFAULT_INLINE_MAX)).toBeString();
  ok('a{color:red}'); ok('a{background:url(/bg.png)}'); ok('a{background:url( "data:image/png;base64,AA==")}'); ok("a{background:url('https://x.test/a.png')}"); ok('a{fill:url(#g)}');
  no('a{background:url(bg.png)}'); no('a{background:url("../bg.png")}'); no('@import "x.css";'); no('a{content:"</style>"}'); no('a{background:image-set("a.png" 1x)}');
  expect(keepLinkedReason('é'.repeat(6), 10)).toContain('12 bytes');
});

test('_headers falls back to one rule per page when a single line would be too long', () => {
  const pages = Array.from({ length: 60 }, (_, i) => ({ path: i ? '/p ' + i : '/', hash: sha('p' + i) }));
  const { text, rules } = headersFile("default-src 'self'", pages);
  expect(rules).toBe(119);
  expect(text).not.toContain('/*');
  expect(text).toContain(`/p%201\n  Content-Security-Policy: default-src 'self'; style-src 'self' ${pages[1].hash}\n/p%201/\n`);
  for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(2000);
  // Pages that share a stylesheet share a hash, so they fit in one rule.
  expect(headersFile("default-src 'self'", pages.map((p) => ({ ...p, hash: sha('same') }))).rules).toBe(1);
});

test('preview sends the policy the build recorded, for pages only', () => {
  const m = { pages: [{ path: '/', csp: 'root' }, { path: '/blog/é', csp: 'post' }, { path: '/plain' }] };
  expect(pageCsp(m, '/')).toEqual({ 'Content-Security-Policy': 'root' });
  expect(pageCsp(m, '/index.html')).toEqual({ 'Content-Security-Policy': 'root' });
  expect(pageCsp(m, '/blog/%C3%A9/')).toEqual({ 'Content-Security-Policy': 'post' });
  expect(pageCsp(m, '/plain')).toEqual({});
  expect(pageCsp(m, '/assets/a.css')).toEqual({});
  expect(pageCsp({}, '/%E0%A4%A')).toEqual({});
});
