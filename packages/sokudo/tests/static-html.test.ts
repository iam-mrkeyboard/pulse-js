/** The HTML of a page without a script is only what the author wrote (#157). */
import { expect, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

const BODY = `<main title="<!--[-->"><p>{posts.length} posts</p><List each={posts} as="post" key="id"><article><Tag name={post.id} /> #{post.id}<b if={post.isNew}>new</b></article></List><pre>{'<!--[-->'}</pre></main>`;
const SCRIPT = "  import Tag from '../Tag.soku';\n  let posts = [{ id: 'a', isNew: true }, { id: 'b' }];\n";

test('no markers without a script, and all of them with one', async () => {
  const fx = await buildFixture({
    'src/Tag.soku': '<i>{name}</i><slot>-</slot>',
    'src/pages/index.soku': `<script>\n${SCRIPT}</script>\n${BODY}`,
    'src/pages/app.soku': `<script>\n${SCRIPT}</script>\n${BODY}\n<button onClick={() => posts.pop()}>Less</button>`,
  });
  try {
    expect(fx.app()).toBe('<main title="<!--[-->"><p>2 posts</p><article><i>a</i>- #a<b>new</b></article><article><i>b</i>- #b</article><pre>&lt;!--[--&gt;</pre></main>');
    for (const marker of ['<!--[-->', '<!--]-->', '<!---->', 'data-p-key="a"']) expect(fx.app('app')).toContain(marker);
    expect((await fx.hydrate('app')).errors).toEqual([]);
    document.querySelector('button')!.click();
    expect(document.querySelectorAll('article').length).toBe(1);
  } finally { fx.cleanup(); }
}, 30_000);
