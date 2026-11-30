// The board's facts for the calm-studio scenes: the same product and plan as studio-polish-data.ts,
// each change in the state Work words it (M1 and four of M2 done, a few under way, the rest later).
import type {
  WorkChange,
  WorkPlan,
} from '../../../packages/admin-shell/src/workbench/studio/work/types.ts';
import { MILESTONES } from './studio-polish-data.ts';

const JOURNEYS: Readonly<Record<string, string>> = {
  M2: 'Write a first note',
  M3: 'Find a note',
  M5: 'Invite a teammate',
};
const AGENT = 'Claude Code';
type Step = Pick<WorkChange, 'state' | 'next' | 'blockers'> & { agent?: string };
/** The changes under way, by id. */
const MOVING: Readonly<Record<string, Step>> = {
  'C-011': { state: 'waiting', next: 'approve' },
  'C-012': { state: 'building', next: 'building', agent: AGENT },
  'C-013': { state: 'blocked', blockers: ['C-012'] },
  'C-014': { state: 'building', next: 'running', agent: AGENT },
  'C-015': { state: 'ready', next: 'ready' },
  'C-017': { state: 'ready', next: 'ready' },
};
const DONE: Step = { state: 'done', next: 'merged' };
const LATER: Step = { state: 'later', next: 'later' };

export function boardPlan(): WorkPlan {
  const changes: WorkChange[] = [];
  let n = 0;
  for (const [id, name, titles] of MILESTONES) {
    const milestone = `${id} ${name}`;
    titles.forEach((title, i) => {
      n += 1;
      const change = `C-${String(n).padStart(3, '0')}`;
      const done = id === 'M1' || (id === 'M2' && i < 4);
      const { agent, ...step } = MOVING[change] ?? (done ? DONE : LATER);
      const col =
        step.state === 'done' ? 'done' : step.state === 'building' ? 'building' : 'planned';
      changes.push({
        card: { id: change, name: title, lane: milestone, col, ...(agent ? { agent } : {}) },
        milestone,
        journey: JOURNEYS[id] ?? '',
        ...step,
      });
    });
  }
  const current = MILESTONES[1];
  return {
    changes,
    milestones: MILESTONES.map(([id, name]) => `${id} ${name}`),
    journeys: [...Object.values(JOURNEYS), ''],
    ...(current ? { currentMilestone: `${current[0]} ${current[1]}` } : {}),
  };
}
