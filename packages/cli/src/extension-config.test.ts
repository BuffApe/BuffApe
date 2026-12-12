import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { configObject, literalGrants } from './commands/extension/config-text.ts';
import { withGrants } from './commands/extension/grants.ts';

const read = (text: string) => literalGrants(configObject(text).fields);
const playground = readFileSync(
  new URL('../../../apps/playground/buffcore.config.ts', import.meta.url),
  'utf8',
);

it('reads the playground config and keeps the key written in the grant', () => {
  const first = read(playground);
  expect(Object.keys(first)).toEqual([
    'feedback',
    'waitlist',
    'payments',
    'affiliates',
    'publish',
    'site',
  ]);
  expect(first.payments).toEqual({
    package: '@buffcore/payments',
    reads: ['contact'],
    hosts: ['api.stripe.com'],
  });
  const renamed = read(playground.replace('feedback:', '"reviews":'));
  expect(renamed.reviews?.package).toBe('@buffcore/feedback');
  expect(Object.hasOwn(renamed, 'feedback')).toBe(false);
});

it('ignores delimiter text in strings and comments without loading the config', () => {
  const config = [
    "throw new Error('the config should never be loaded');",
    "// export default defineProduct({ extensions: { fake: { package: 'wrong' } } });",
    'export default defineProduct({',
    '  name: "}] \\" extensions",',
    "  nested: { extensions: 'ignored' },",
    '  extensions: /* ] } */ {',
    '    box: { package: `@example/box`, hosts: [\']\', "}"] },',
    '  }, // } ]',
    '});',
  ].join('\n');
  expect(read(config)).toEqual({ box: { package: '@example/box', hosts: [']', '}'] } });
  expect(read(withGrants(config, { other: { package: '@example/other' } }))).toEqual({
    other: { package: '@example/other', reads: [], hosts: [] },
  });
});

it.each([
  ['{ ...grants }', 'extensions'],
  ['{ [key]: { package: "box" } }', 'extensions'],
  ['{ box: { ...grant, package: "box" } }', 'extensions.box'],
  ['{ box: { package: name } }', 'extensions.box.package'],
  ['{ box: { package: choose ? "yes" : "no" } }', 'extensions.box.package'],
  ['choose ? {} : {}', 'extensions'],
  ['{ box: { package: "one" }, "box": { package: "two" } }', 'extensions'],
])('refuses %s', (extensions, field) => {
  const source = ['export default defineProduct({ extensions: ', extensions, ' });'].join('');
  expect(() => read(source)).toThrow(`Cannot read ${field} in buffcore.config.ts as a literal.`);
});

it('reads a missing extensions field as none and preserves unrelated fields when editing', () => {
  const source = "export default defineProduct({ name: 'demo' /* keep { this */ });";
  expect(read(source)).toEqual({});
  const added = withGrants(source, { box: { package: 'box' } });
  expect(added).toContain("name: 'demo', /* keep { this */");
  expect(read(added).box?.package).toBe('box');
  expect(read(withGrants(added, {}))).toEqual({});
});
