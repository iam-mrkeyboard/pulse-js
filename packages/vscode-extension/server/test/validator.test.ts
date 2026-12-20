import { beforeAll, expect, test } from 'bun:test';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { PulseParser } from '../src/parser';
import { PulseValidator } from '../src/validator';

const parser = new PulseParser();
const validator = new PulseValidator(parser);
beforeAll(() => parser.init());

async function unknowns(template: string) {
  const source =
    '<script>\n  const [n, setN] = createSignal(0);\n</script>\n' + template;
  const document = TextDocument.create(
    'file:///sample.pulse',
    'pulse',
    1,
    source,
  );
  const diagnostics = await validator.validateTextDocument(document);
  return diagnostics
    .filter((d) => d.message.includes('is not defined'))
    .map((d) => document.getText(d.range));
}

test('template text is literal and both signal bindings are declared', async () => {
  expect(await unknowns('<p>{`total ${n()}`}</p>{setN}')).toEqual([]);
});

test('nested expressions preserve the exact range of unknown references', async () => {
  const template =
    '<p>{  `closing } ${`nested ${({ label: n() }).label}`} ${missing}` } {other}</p>';
  expect(await unknowns(template)).toEqual(['missing', 'other']);
});

test('computed keys and shorthand values are references, ordinary keys are not', async () => {
  const template =
    '<p>{({ key: "literal", [computed]: n(), shorthand }).key}</p>';
  expect(await unknowns(template)).toEqual(['computed', 'shorthand']);
});

test('List bindings stay local to the row', async () => {
  const template =
    '<List each={rows} as="row"><p>{`${index}: ${row.name}`}</p></List><p>{row}</p>';
  expect(await unknowns(template)).toEqual(['row']);
});

test('function parameters do not hide missing variables outside the callback', async () => {
  expect(await unknowns('<p>{[n()].map(e => `value ${e}`)} {e}</p>')).toEqual([
    'e',
  ]);
});

test('a partial expression does not hide the next diagnostic', async () => {
  expect(await unknowns('<p>{n() + } {missing}</p>')).toEqual(['missing']);
});

test('default and outer List bindings remain visible in nested rows', async () => {
  const template =
    '<List each={groups} as="group"><List each={group.rows}>{group.name} {item} {index}</List></List><p>{item} {index}</p>';
  expect(await unknowns(template)).toEqual(['item', 'index']);
});
