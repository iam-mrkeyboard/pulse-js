import { expect, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

test('a nested JSON-LD script stays in the rendered page without a setup block', async () => {
  const data = '<script type="application/ld+json">{"@context": "https://schema.org", "name": "x"}</script>';
  const fx = await buildFixture({ 'src/pages/index.pulse': `<main>\n  ${data}\n  <p>hi</p>\n</main>` });
  try {
    expect(fx.app()).toContain(data);
    expect(fx.app()).toContain('<p>hi</p>');
  } finally {
    fx.cleanup();
  }
});

test('template raw text does not displace component setup or styles', async () => {
  const data = '<script type="application/json">{"id": 42}</script>';
  const inline = '<script>if (window.ready) { start(); }</script>';
  const css = '<style>p { color: blue; }</style>';
  const fx = await buildFixture({
    'src/pages/index.pulse': `${data}
<main>${inline}${css}<p>{name}</p></main>
<script>const name = 'hello';</script>
<style>body { color: green; }</style>`,
  });
  try {
    expect(fx.app()).toContain(data);
    expect(fx.app()).toContain(inline);
    expect(fx.app()).toContain(css);
    expect(fx.app()).toContain('<p>hello</p>');
    expect(fx.app()).not.toContain('color: green');
  } finally {
    fx.cleanup();
  }
});

test('external scripts and raw markup coexist with bare leading setup code', async () => {
  const external = '<script src="/analytics.js"></script>';
  const fx = await buildFixture({
    'src/pages/index.pulse': `const title = 'page';
${external}
<main><code is:raw><script>sample()</script></code><p>{title}</p></main>`,
  });
  try {
    expect(fx.app()).toContain(external);
    expect(fx.app()).toContain('<code><script>sample()</script></code>');
    expect(fx.app()).toContain('<p>page</p>');
  } finally {
    fx.cleanup();
  }
});
