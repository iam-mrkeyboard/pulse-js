/**
 * The program that TypeScript starts to read `.soku` and `.pulse` files: a content mapper
 * (https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html). `typescript.contentMapper`
 * in package.json names it. It gets a file and answers with TypeScript, and with the place of each part.
 */
import { checkedFile, type Segment } from './component';

/** Ours is the only kind of error, so it needs no number that says which. */
const CODE = 1;

/** Parts of the code that the author did not write. An error there is about our code, and says nothing. */
function ownParts(segments: Segment[], length: number): [start: number, end: number][] {
  const parts: [number, number][] = [];
  let at = 0;
  for (const [start, size] of segments) {
    if (start > at) parts.push([at, start]);
    at = start + size;
  }
  if (length > at) parts.push([at, length]);
  return parts;
}

function transform(content: string) {
  const { code, segments, problem } = checkedFile(content);
  return {
    text: code,
    extension: '.ts',
    mappings: segments,
    diagnosticDirectives: { unusedExpectDirectiveDiagnostics: [], directives: ownParts(segments, code.length).map(([start, end]) => [0, 0, start, end, 0]) },
    diagnostics: problem ? [{ messageText: problem.message, start: problem.at, length: 1, code: CODE }] : [],
  };
}

export function answer(method: string, params: any): unknown {
  switch (method) {
    case 'initialize': return { positionEncoding: 'utf-16', diagnosticSource: 'sokudo' };
    case 'openProject': return {};
    case 'transform': return transform(params.content);
    default: return null;
  }
}

/** Answers on the standard input and output. Messages are JSON, each after a line with its length in bytes. */
export async function listen(reply = answer) {
  let waiting = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    waiting = Buffer.concat([waiting, chunk]);
    for (;;) {
      const start = waiting.indexOf('\r\n\r\n') + 4;
      const length = start > 3 ? Number(/content-length: *(\d+)/i.exec(waiting.toString('latin1', 0, start))?.[1]) : NaN;
      if (!(waiting.length >= start + length)) break;
      const { id, method, params } = JSON.parse(waiting.toString('utf8', start, start + length));
      waiting = waiting.subarray(start + length);
      let result: object;
      try {
        result = { result: reply(method, params) };
      } catch (error: any) {
        result = { error: { code: -32603, message: String(error?.stack ?? error) } };
      }
      const text = JSON.stringify({ jsonrpc: '2.0', id, ...result });
      if (id !== undefined) process.stdout.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
    }
  }
}

if (import.meta.main) await listen();
