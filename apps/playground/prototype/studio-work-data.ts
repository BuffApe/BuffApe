import { journeyLabels, milestoneFixtures } from './studio-work-fixture.ts';

export type WorkView = 'list' | 'milestone' | 'journey';
export type WorkState = 'waiting' | 'building' | 'ready' | 'blocked' | 'done' | 'later';
export type WorkLook =
  | 'default'
  | 'milestone'
  | 'journey'
  | 'group-expanded'
  | 'done-expanded'
  | 'few'
  | 'empty';

type SampleKey = `sample.${'change' | 'milestone' | 'journey'}.${string}`;

export interface WorkLabel {
  id: string;
  title: SampleKey;
}

export interface WorkChange extends WorkLabel {
  state: WorkState;
  milestone: string;
  journey: string;
  dependsOn: readonly string[];
  activity?: 'approve' | 'confirm' | 'tests' | 'matching';
}

export interface WorkPlan {
  changes: readonly WorkChange[];
  milestones: readonly WorkLabel[];
  journeys: readonly WorkLabel[];
  currentMilestone: string;
}

const sampleEn: Record<SampleKey, string> = {};
const sampleEs: Record<SampleKey, string> = {};

function sample(
  kind: 'change' | 'milestone' | 'journey',
  id: string,
  names: readonly [string, string],
): WorkLabel {
  const title = `sample.${kind}.${id}` as const;
  sampleEn[title] = names[0];
  sampleEs[title] = names[1];
  return { id, title };
}

const current = 'M3';
const changeId = (number: number) => `C-${String(number).padStart(3, '0')}`;

const now: readonly [WorkState, string, WorkChange['activity']?, number?][] = [
  ['done', 'find'],
  ['waiting', 'offline', 'approve'],
  ['building', 'offline', 'tests'],
  ['blocked', 'offline', undefined, 14],
  ['waiting', 'write', 'confirm'],
  ['building', 'find', 'matching'],
  ['ready', 'find'],
  ['blocked', 'language', undefined, 17],
  ['done', 'find'],
  ['done', 'find'],
  ['later', 'write', undefined, 13],
  ['later', 'access', undefined, 13],
  ['later', 'offline', undefined, 14],
  ['later', 'find', undefined, 17],
];

const milestoneJourneys = [
  'write',
  'access',
  'find',
  'reading',
  'language',
  'write',
  'support',
  'privacy',
  'reading',
  'access',
  'find',
  'offline',
  'find',
  'reading',
  'reading',
  'access',
  'language',
  'privacy',
  'offline',
  'support',
  'privacy',
  'find',
];

function makePlan(): WorkPlan {
  let number = 0;
  const changes: WorkChange[] = [];
  const milestones = milestoneFixtures.map(([name, names], milestoneIndex) => {
    const milestone = sample('milestone', `M${milestoneIndex + 1}`, name);
    names.forEach((title, changeIndex) => {
      number += 1;
      const [state, journey, activity, after] = (milestone.id === current
        ? now[changeIndex]
        : undefined) ?? [
        milestoneIndex < 2 ? 'done' : 'later',
        milestoneJourneys[milestoneIndex] ?? 'find',
        undefined,
        milestoneIndex > 2 ? number - 1 : undefined,
      ];
      changes.push({
        ...sample('change', changeId(number), title),
        state,
        journey,
        milestone: milestone.id,
        activity,
        dependsOn: after ? [changeId(after)] : [],
      });
    });
    return milestone;
  });
  return {
    changes,
    milestones,
    journeys: Object.entries(journeyLabels).map(([id, label]) => sample('journey', id, label)),
    currentMilestone: current,
  };
}

export const workPlan = makePlan();
export const smallWorkPlan: WorkPlan = {
  changes: workPlan.changes
    .filter(({ id }) => ['C-013', 'C-014', 'C-018'].includes(id))
    .map((change, index) => ({ ...change, id: changeId(index + 1) })),
  milestones: workPlan.milestones.filter(({ id }) => id === current),
  journeys: workPlan.journeys.filter(({ id }) => id === 'offline' || id === 'find'),
  currentMilestone: current,
};
export const emptyWorkPlan: WorkPlan = {
  changes: [],
  milestones: [],
  journeys: [],
  currentMilestone: '',
};
export const sampleCatalog = { en: sampleEn, es: sampleEs };
