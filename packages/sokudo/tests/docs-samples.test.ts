/** Every code sample on the docs site and in the READMEs is code that Sokudo takes. */
import { expect, test } from 'bun:test';
import path from 'node:path';
import { createDefaultConfig } from '../src/bundler/types';
import { ComponentCompiler } from '../src/server/component-compiler';

const root = path.join(import.meta.dir, '../../..');
const plain = (code: string) => code.replace(/&(lt|gt|amp|#123|#125);/g, (_, name) => ({ lt: '<', gt: '>', amp: '&', '#123': '{', '#125': '}' })[name as 'lt']!);

/** The samples of a file, each as the component that a reader would make of it. */
function samples(file: string, text: string): string[] {
  const found = file.endsWith('.md') ? [...text.matchAll(/^```html\n([^]*?)^```/gm)].map((m) => m[1]!) : [...text.matchAll(/<pre><code is:raw>([^]*?)<\/code><\/pre>/g)].map((m) => plain(m[1]!));
  return found.flatMap((sample) => {
    // Several files in one sample, each under a comment with its name.
    const files = sample.split(/^<!-- \w+\.(?:soku|pulse) -->\n/m);
    if (files.length > 1) return files.slice(1);
    if (/^\s*</.test(sample)) return [sample];
    // Only a script. Settings (`export default`) are not for a component.
    return /^\s*(?:\/\/|const|let|import|when|createEffect)/.test(sample) && !/^export /m.test(sample) ? [`<script>\n${sample}\n</script>\n<p></p>`] : [];
  });
}

test('every sample compiles', async () => {
  const compiler = new ComponentCompiler(createDefaultConfig()), problems: string[] = [];
  let count = 0;
  for (const file of ['README.md', 'packages/sokudo/README.md', ...[...new Bun.Glob('apps/docs/src/pages/**/*.soku').scanSync(root)].filter((name) => !name.includes('/blog/')).sort()]) {
    for (const [i, sample] of samples(file, await Bun.file(path.join(root, file)).text()).entries()) {
      count++;
      await compiler.compile(path.join(root, `sample/src/components/Sample${count}.pulse`), sample).catch((error: Error) => problems.push(`${file}, sample ${i + 1}: ${error.message}`));
    }
  }
  expect(problems).toEqual([]);
  expect(count).toBeGreaterThan(40);
});
