// The milestones' names and the board's lanes, for the later samples of Notes.
import type { BoardLane } from '../admin/src/prototype/views.ts';

export const M1 = 'M1 Write and keep';
export const M2 = 'M2 A title for every note';
export const M3 = 'M3 Never lose a word';

export const lanes = (...ids: string[]): BoardLane[] =>
  ids.map((id) => ({
    id,
    label: ({ M1, M2, M3 } as Record<string, string>)[id],
    done: id === 'M1',
  }));
