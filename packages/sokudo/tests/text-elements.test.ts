/** <textarea> and <title> hold only text: a browser shows a comment or a tag in them as it is written (#202). */
import { expect, test } from 'bun:test';
import { buildFixture } from './helpers/fixture';

const build = (markup: string, script = '', files: Record<string, string> = {}) => buildFixture({
  ...files, 'src/pages/index.pulse': `<script>\n  const [n, setN] = createSignal(1);\n${script}\n</script>\n<main>${markup}<button onClick={() => setN(n() + 1)}>b</button></main>`,
});
/** The text of the elements on the server's page, then after hydration and after a click. */
const texts = async (markup: string, script = '', files: Record<string, string> = {}) => {
  const fx = await build(markup, script, files);
  try {
    const server = [...fx.html().split('<main')[1].matchAll(/<(?:textarea|title)[^>]*>([^]*?)<\/(?:textarea|title)>/g)].map(([, text]) => text);
    const { errors } = await fx.hydrate();
    const now = () => [...document.querySelectorAll<HTMLTextAreaElement>('main textarea, main title')].map((el) => [el.childNodes.length, el.localName === 'textarea' ? el.value : el.textContent] as const);
    const before = now();
    document.querySelector('button')!.click();
    expect(errors).toEqual([]);
    // One node: a second one can only be reached through a comment.
    for (const [nodes] of [...before, ...now()]) expect(nodes).toBeLessThanOrEqual(1);
    return { server, before: before.map(([, text]) => text), after: now().map(([, text]) => text) };
  } finally {
    fx.cleanup();
  }
};

test('text and expressions together', async () => {
  const { server, before, after } = await texts([
    '<textarea>Count {n()}</textarea>', '<title>{n()} new {n() === 1 ? "message" : "messages"}</title>', '<textarea>{n()}{n()}</textarea>', '<textarea>{n()}</textarea>',
    '<textarea>a &lt;b&gt; caf&eacute; "q" \\ {n()}{null}{false}{/* no */}{"!"}\n  second line</textarea>', '<textarea>\n{n()}\n</textarea>', '<textarea>\nx {n()}</textarea>',
  ].join(''));
  expect(server).toEqual(['Count 1', '1 new message', '11', '1', 'a &lt;b&gt; café "q" \\ 1!\n  second line', '1\n', 'x 1']);
  expect(before).toEqual(['Count 1', '1 new message', '11', '1', 'a <b> café "q" \\ 1!\n  second line', '1\n', 'x 1']);
  expect(after).toEqual(['Count 2', '2 new messages', '22', '2', 'a <b> café "q" \\ 2!\n  second line', '2\n', 'x 2']);
});

test('in rows and in a component, with its own text for each', async () => {
  const result = await texts('<List each={[1, 2]} as="x"><textarea>row {x} of {n()}</textarea></List><Field text={n()} />', "  import Field from '../Field.pulse';", { 'src/Field.pulse': '<label><textarea>prop {text}</textarea></label>' });
  expect(result).toEqual({ server: ['row 1 of 1', 'row 2 of 1', 'prop 1'], before: ['row 1 of 1', 'row 2 of 1', 'prop 1'], after: ['row 1 of 2', 'row 2 of 2', 'prop 2'] });
});

test('tags and comments are text, as in a browser', async () => {
  const markup = ['<textarea><b>x</b> <!-- y --> a < b</textarea>', '<textarea><p>{n()}</textarea>', '<title></title>', '<textarea is:raw>{n()} <Show></textarea>', '<textarea></textareas><slots></TEXTAREA >'];
  const { server, before } = await texts(markup.join(''));
  expect(server).toEqual(['&lt;b&gt;x&lt;/b&gt; &lt;!-- y --&gt; a &lt; b', '&lt;p&gt;1', '', '{n()} &lt;Show&gt;', '&lt;/textareas&gt;&lt;slots&gt;']);
  expect(before).toEqual(['<b>x</b> <!-- y --> a < b', '<p>1', '', '{n()} <Show>', '</textareas><slots>']);
  // Nor does the scope of a <style> add anything to the text.
  const fx = await buildFixture({ 'src/pages/index.pulse': '<main><textarea><b>x</b></textarea></main><style>b { color: red }</style>' });
  expect(fx.html()).toMatch(/<textarea[^>]*>&lt;b&gt;x&lt;\/b&gt;<\/textarea>/);
  fx.cleanup();
});

test('the title of an <svg> is an element like others', async () => {
  const fx = await build('<svg viewBox="0 0 1 1"><title>Icon {n()}</title></svg><Icon>Own {n()}</Icon>', "  import Icon from '../Icon.pulse';", { 'src/Icon.pulse': '<svg><title>{children}</title></svg>' });
  const { errors } = await fx.hydrate();
  document.querySelector('button')!.click();
  expect([errors, ...[...document.querySelectorAll('svg title')].map((el) => el.textContent)]).toEqual([[], 'Icon 2', 'Own 2']);
  fx.cleanup();
});

test('what cannot be text is refused by name', async () => {
  const only = 'which holds only text. Write the text itself, with {expressions} in it';
  expect(build('<textarea><Show when={n()}>x</Show></textarea>')).rejects.toThrow(`<Show> cannot be in <textarea>, ${only}`);
  expect(build('<title><Field /></title>', "  import Field from '../Field.pulse';", { 'src/Field.pulse': '<b>x</b>' })).rejects.toThrow(`<Field> cannot be in <title>, ${only}`);
  expect(build('<Field>x</Field>', "  import Field from '../Field.pulse';", { 'src/Field.pulse': '<textarea>{children}</textarea>' })).rejects.toThrow(`{children} cannot be in <textarea>, ${only}`);
  expect(build('<Field>x</Field>', "  import Field from '../Field.pulse';", { 'src/Field.pulse': '<textarea><slot /></textarea>' })).rejects.toThrow(`<slot> cannot be in <textarea>, ${only}`);
  expect(build('<textarea>{n()}')).rejects.toThrow('<textarea> is never closed');
  expect(build('<textarea>{save}x</textarea>', '  const save = () => 1;')).rejects.toThrow('save is a function. To show its result, write {save()}');
});

test('every named character works in a prop too', async () => {
  const fx = await build('<Field text="caf&eacute; &hellip; &amp;copy; &nope; ?a=1&copy=2" />', "  import Field from '../Field.pulse';", { 'src/Field.pulse': '<p>{text}</p>' });
  expect(fx.html()).toContain('<p>café … &amp;copy; &amp;nope; ?a=1&amp;copy=2</p>');
  fx.cleanup();
});

test('an arrow in a text', async () => {
  const fx = await build('<p>a --> b {n()} --> c</p><pre is:raw>x --> {y}</pre><script>let i = 1; while (i --> 0);</script>');
  const { errors } = await fx.hydrate();
  expect([errors, document.querySelector('p')!.textContent, document.querySelector('pre')!.textContent]).toEqual([[], 'a --> b 1 --> c', 'x --> {y}']);
  expect(fx.html()).toContain('while (i --> 0)');
  fx.cleanup();
});
