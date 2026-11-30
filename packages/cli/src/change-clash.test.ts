import { describe, expect, it } from 'vitest';
import { clashEntities, clashes } from './commands/change-clash.ts';
import type { ChangeHeader } from './commands/change-file.ts';

const change = (touches: Partial<ChangeHeader['touches']>) => ({
  touches: { modules: [], screens: [], tables: [], services: [], ...touches },
});

describe('change clashes', () => {
  it('retains screen, table and service kinds even when their names match', () => {
    const touches = change({
      screens: ['people', 'people'],
      tables: ['people'],
      services: ['people'],
    });
    expect(clashEntities(touches, touches)).toEqual([
      { kind: 'screen', name: 'people' },
      { kind: 'table', name: 'people' },
      { kind: 'service', name: 'people' },
    ]);
    expect(clashes(touches, touches)).toEqual(['people']);
  });
  it('returns each shared screen, table and service once in stable order', () => {
    const a = change({ screens: ['members', 'members'], tables: ['people'], services: ['mail'] });
    const b = change({ screens: ['members'], tables: ['people'], services: ['mail', 'other'] });
    expect(clashes(a, b)).toEqual(['mail', 'members', 'people']);
    expect(clashes(b, a)).toEqual(clashes(a, b));
  });

  it('does not confuse entities in different categories', () => {
    expect(clashes(change({ screens: ['people'] }), change({ tables: ['people'] }))).toEqual([]);
  });

  it('does not count shared modules or registries such as scene lists and indexes', () => {
    const registries = ['prototype/scenes.ts', 'src/modules/people/index.ts'];
    const a = { ...change({ modules: ['people'], screens: ['list'] }), registries };
    const b = { ...change({ modules: ['people'], screens: ['edit'] }), registries };
    expect(clashes(a, b)).toEqual([]);
  });
});
