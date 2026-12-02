import { describe, expect, it } from 'vitest';
import { type DataPlaceId, type DrawPlaceId, PLACE_VERSIONS, type PlaceId } from './workbench.ts';

describe('the host places contract', () => {
  it('versions every place, including all six approvals and the named page tabs', () => {
    // `side:prototype` moved beside the prototype in version 2; every other place is at 1.
    expect(
      Object.entries(PLACE_VERSIONS).every(
        ([id, version]) => version === (id === 'side:prototype' ? 2 : 1),
      ),
    ).toBe(true);
    expect(Object.keys(PLACE_VERSIONS).filter((id) => id.startsWith('approve:'))).toEqual([
      'approve:brand',
      'approve:prototype',
      'approve:release',
      'approve:money',
      'approve:data',
      'approve:plan',
    ]);
    expect(PLACE_VERSIONS['tabs:live']).toBe(1);
    expect(PLACE_VERSIONS.screen).toBe(1);
    expect(PLACE_VERSIONS['dialog:host']).toBe(1);
  });

  it('versions the two drawing places and the two data places at 1', () => {
    for (const id of ['setup.end', 'issues.top', 'issues.source', 'work.changes'] as const)
      expect(PLACE_VERSIONS[id]).toBe(1);
  });

  it('splits data places, which a host cannot draw into, from drawing places', () => {
    const data = ['issues.source', 'work.changes'] as const satisfies readonly DataPlaceId[];
    // Every data place is a place, and a drawing place is never a data place.
    const all = data satisfies readonly PlaceId[];
    expect(all).toHaveLength(2);
    // @ts-expect-error a data place is not a drawing place
    const notDrawn: DrawPlaceId = 'work.changes';
    // @ts-expect-error a data place is not a drawing place
    const notDrawnEither: DrawPlaceId = 'issues.source';
    const drawn: DrawPlaceId[] = ['setup.end', 'issues.top', 'agents.end'];
    // @ts-expect-error a drawing place is not a data place
    const notData: DataPlaceId = 'setup.end';
    expect([notDrawn, notDrawnEither, drawn, notData]).toBeTruthy();
    // The two lists together are every place.
    expect(Object.keys(PLACE_VERSIONS)).toEqual(expect.arrayContaining([...data, ...drawn]));
  });
});
