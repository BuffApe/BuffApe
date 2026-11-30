import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { type PlanningState, planningData } from './studio-planning-data.ts';

const states: readonly [PlanningState, string][] = [
  ['save-brief', 'Brief: Save this step'],
  ['save-plan', 'Plan: Save this step'],
  ['writing-brief', 'Brief: being written'],
  ['writing-plan', 'Plan: being written'],
  ['brief-answer', 'Brief: answer in place'],
  ['plan-change', 'Plan: read a change'],
  ['journeys-empty', 'Journeys: write the journeys'],
  ['saved-brief', 'Brief: saved commit'],
  ['save-journeys', 'Journeys: Save this step'],
];
export const studioPlanningScenes = states.map(([state, title]) => ({
  key: `studio-${state}`,
  title,
  surface: 'admin',
  group: 'Workbench studio',
  view: 'StudioPlanning',
  props: { state, ...planningData(state) },
})) satisfies SceneInput<{ admin: typeof admin }>[];
