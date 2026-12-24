/** <html>, <head> and <body> in a page: Sokudo writes those tags, and keeps what is in the page's own (#162). */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { buildFixture, $, type Fixture } from './helpers/fixture';

const count = '<script>\n  const [n, setN] = createSignal(0);\n</script>\n\n';
const button = '<button onClick={() => setN(n() + 1)}>{n}</button>';
const files = {
  document: '<!DOCTYPE html>\n<html lang="sw">\n<head>\n  <title>Kamili</title>\n  <meta name="description" content="d">\n</head>\n<body class="dark">\n  <h1>Full doc</h1>\n  <p>one <b>two</b> three</p>\n</body>\n</html>\n',
  body: '<body><h1>first</h1><p>second</p></body>',
  capitals: '<HTML><BODY><h1>first</h1><p>second</p></BODY></HTML>',
  inside: '<main><body><h1>first</h1></body><p>second</p></main>',
  interactive: `${count}<body>${button}</body>`,
  whole: `${count}<html>\n<head><title>t</title></head>\n<body>\n  <h1>Count {n}</h1>\n  <Show when={n() > 0}><b class="more">more</b></Show>\n  ${button}\n</body>\n</html>`,
  dropped: `${count}<body class={'c' + n()} onClick={() => setN(5)}>${button}</body>`,
  components: "<script>\n  import Body from '../components/Body.pulse';\n  import Wrapped from '../components/Wrapped.pulse';\n</script>\n<main><Body /><Wrapped /></main>",
  plain: '<!DOCTYPE html>\n<header>a</header><h1>plain</h1>',
};
const bare = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/ data-on-\w+="[^"]*"/g, '');

let fx: Fixture;
let warnings: string[];

beforeAll(async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  fx = await buildFixture({
    'src/components/Body.pulse': '<section class="component">a component called Body</section>',
    'src/components/Wrapped.pulse': '<body><i>wrapped</i></body>',
    ...Object.fromEntries(Object.entries(files).map(([name, source]) => [`src/pages/${name}.pulse`, source])),
  }).finally(() => {
    warnings = warn.mock.calls.map(([message]) => String(message));
    warn.mockRestore();
  });
});
afterAll(() => fx?.cleanup());

describe('a page with its own <html>, <head> or <body>', () => {
  test('keeps everything inside them', () => {
    expect(bare(fx.app('document'))).toBe('<title>Kamili</title><meta name="description" content="d"><h1>Full doc</h1><p>one <b>two</b> three</p>');
    for (const page of ['body', 'capitals']) expect(bare(fx.app(page))).toBe('<h1>first</h1><p>second</p>');
    expect(bare(fx.app('inside'))).toBe('<main><h1>first</h1><p>second</p></main>');
    expect(bare(fx.app('components'))).toBe('<main><section class="component">a component called Body</section><i>wrapped</i></main>');
  });

  test('writes each of those tags once', () => {
    for (const page of Object.keys(files)) {
      for (const tag of ['html', 'head', 'body']) expect([page, tag, fx.html(page).match(new RegExp(`<${tag}[ >]`, 'gi'))?.length]).toEqual([page, tag, 1]);
    }
  });

  test('works in the browser', async () => {
    let page = await fx.hydrate('interactive');
    expect(page).toEqual({ errors: [], replaceWith: 0 });
    expect($('#app button')!.textContent).toBe('0');
    $('#app button')!.click();
    expect($('#app button')!.textContent).toBe('1');

    page = await fx.hydrate('whole');
    expect(page).toEqual({ errors: [], replaceWith: 0 });
    expect([$('#app h1')!.textContent, $('.more')]).toEqual(['Count 0', null]);
    $('#app button')!.click();
    expect([$('#app h1')!.textContent, $('.more')?.textContent, $('#app button')!.textContent]).toEqual(['Count 1', 'more', '1']);
  });

  test('warns once per file, with the place and what is left out', () => {
    const about = (page: string) => warnings.filter((w) => w.includes(`/${page}.pulse:`));
    expect(about('document')).toHaveLength(1);
    expect(about('document')[0]).toContain('Sokudo writes <html>, <head> and <body> itself, so the ones here are left out, with lang on <html> and class on <body>. A page is only what goes inside <body>');
    expect(about('document')[0]).toMatch(/document\.pulse:2:1\)$/);
    expect(about('body')[0]).toContain('Sokudo writes <html>, <head> and <body> itself, so the <body> here is left out. A page is');
    expect(about('interactive')[0]).toMatch(/interactive\.pulse:5:1\)$/);
    expect(about('dropped')[0]).toContain('is left out, with class and onClick on <body>.');
    expect(about('Wrapped')).toHaveLength(1);
    for (const page of ['plain', 'components', 'Body']) expect(about(page)).toEqual([]);
  });
});
