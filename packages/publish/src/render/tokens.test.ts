// @vitest-environment node
// The tokens a block renderer's styles read that the theme doesn't define.
import type { App } from '@buffcore/server';
import { expect, it } from 'vitest';
import type { BlockRenderer } from './blocks.ts';
import { unknownTokens } from './tokens.ts';

/** An app whose composition holds only these renderers. */
const appWith = (renderers: Record<string, Partial<BlockRenderer>>) =>
  ({
    composition: {
      registries: new Map([['publish.renderers', new Map(Object.entries(renderers))]]),
    },
  }) as unknown as App;

const THEME = ':root{--space-4:16px;--brand-solid:#123456}';

it('names the tokens a renderer reads that the theme, the frame and its own styles leave out', () => {
  const app = appWith({
    'x.quote': {
      css: '.q{padding:var(--space-4);border-color:var( --brand-solid );width:var(--border-width-thick)}',
    },
    'x.card': { css: '.c{--c-gap:4px;gap:var(--c-gap);margin:var(--nope, 2px)}' },
    'x.plain': {},
  });
  expect(unknownTokens(app, THEME)).toEqual({ 'x.quote': ['--border-width-thick'] });
  expect(unknownTokens(app, `${THEME}:root{--border-width-thick:2px}`)).toEqual({});
});
