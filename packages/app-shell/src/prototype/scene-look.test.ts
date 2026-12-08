import { extendTheme, lookChange, themes } from '@buffcore/tokens';
import { describe, expect, it } from 'vitest';
import { lookFromHash } from './scene-look.ts';

const look = extendTheme(themes.warm, {
  key: 'paper',
  label: 'Paper and ink',
  color: { light: { 'brand-solid': '#c2410c' } },
});
const hash = (value: unknown) =>
  `#${new URLSearchParams({ look: typeof value === 'string' ? value : JSON.stringify(value) })}`;

describe('a look in the scene address', () => {
  it('is the starter with the look’s change put back', () => {
    expect(lookFromHash(hash(lookChange(look, themes.warm)))).toEqual(look);
  });

  it('is nothing without one, or when it names no starter or does not parse', () => {
    expect(lookFromHash('')).toBeUndefined();
    expect(lookFromHash('#other=1')).toBeUndefined();
    expect(lookFromHash(hash({ base: 'mine', change: {} }))).toBeUndefined();
    expect(lookFromHash(hash({ base: 'warm', change: [] }))).toBeUndefined();
    expect(lookFromHash(hash('{not json'))).toBeUndefined();
  });
});
