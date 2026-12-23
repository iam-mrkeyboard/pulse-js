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

test('every package has the same version, and a new app asks for it', () => {
  expect([root, docs, counter, create].map(({ version }) => version)).toEqual([pkg.version, pkg.version, pkg.version, pkg.version]);
  expect(template.dependencies.sokudo).toBe(`^${pkg.version}`);
});
