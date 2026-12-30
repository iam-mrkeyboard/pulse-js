import { test, expect } from 'bun:test';
import pkg from '../package.json';
import { VERSION } from '../src/version';
import { VERSION as exported } from '../src/index';
import root from '../../../package.json';
import docs from '../../../apps/docs/package.json';
import counter from '../../../examples/counter/package.json';
import create from '../../create-sokudo/package.json';
import template from '../../create-sokudo/templates/basic/package.json';

test('VERSION matches package.json (CLI, dev server, manifest and HMR client all use it)', () => {
  expect(VERSION).toBe(pkg.version);
  expect(exported).toBe(pkg.version);
});

test('every package has the same version, and the apps ask for it', () => {
  expect([root, docs, counter, create].map(({ version }) => version)).toEqual([pkg.version, pkg.version, pkg.version, pkg.version]);
  // With another range, Bun installs the examples of this repository from npm instead of linking the code here.
  expect([template, docs, counter].map(({ dependencies }) => dependencies.sokudo)).toEqual(Array(3).fill(`^${pkg.version}`));
});
