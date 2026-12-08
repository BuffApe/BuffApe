import { describe, expect, it } from 'vitest';
import { extendTheme } from './extend.ts';
import { themes } from './index.ts';
import { applyLookChange, lookChange } from './look.ts';

const look = extendTheme(themes.warm, {
  key: 'paper',
  label: 'Paper and ink',
  color: { light: { 'brand-solid': '#c2410c' }, dark: { 'brand-solid': '#fb923c' } },
  radius: { 'radius-control': 6 },
});

describe('a look as its change from a starter', () => {
  it('carries only what the look changes', () => {
    const { base, change } = lookChange(look, themes.warm);
    expect(base).toBe('warm');
    expect(change).toMatchObject({
      key: 'paper',
      label: 'Paper and ink',
      extends: 'warm',
      color: { light: { 'brand-solid': '#c2410c' }, dark: { 'brand-solid': '#fb923c' } },
      radius: { 'radius-control': 6 },
    });
    expect(Object.keys((change.color as Record<string, object>).light ?? {})).toEqual([
      'brand-solid',
    ]);
    // Small enough for a scene's address: a starter's whole theme is many times this.
    expect(JSON.stringify(change).length).toBeLessThan(JSON.stringify(look).length / 10);
  });

  it('gives the same theme back from the starter and the change', () => {
    const { change } = lookChange(look, themes.warm);
    expect(applyLookChange(themes.warm, change)).toEqual(look);
  });

  it('changes nothing for the starter itself', () => {
    expect(lookChange(themes.bold, themes.bold).change).toEqual({});
    expect(applyLookChange(themes.bold, {})).toEqual(themes.bold);
  });
});
