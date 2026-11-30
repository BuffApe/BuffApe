import type { SceneInput } from '@buffcore/config';
import type * as admin from './views.ts';

const choice = {
  agent: 'codex',
  by: 'ana@example.test',
  at: '2026-11-06T12:00:00.000Z',
  commit: 'a'.repeat(40),
};
const viewer = { name: 'Ana', email: choice.by, role: 'owner', rights: 'all' as const };
export const autoScenes = [
  {
    key: 'studio-auto-brief',
    title: 'Autopilot: saved brief',
    surface: 'admin',
    group: 'Workbench studio',
    view: 'AutoChoiceScene',
    props: { viewer, page: 'brief', choices: [{ ...choice, step: 'brief' }] },
  },
  {
    key: 'studio-auto-brand',
    title: 'Autopilot: brand chosen for you',
    surface: 'admin',
    group: 'Workbench studio',
    view: 'AutoChoiceScene',
    props: {
      viewer,
      page: 'brand',
      choices: [],
      approval: {
        name: choice.by,
        agent: choice.agent,
        forYou: true,
        at: choice.at,
        direction: 'Neutral',
        commit: choice.commit,
      },
    },
  },
  {
    key: 'studio-auto-merge',
    title: 'Autopilot: merged change and revert',
    surface: 'admin',
    group: 'Workbench studio',
    view: 'AutoChoiceScene',
    props: {
      viewer,
      page: 'work',
      choices: [
        { ...choice, step: 'merge', change: 'C-001', revert: `git revert -m 1 ${choice.commit}` },
      ],
    },
  },
] satisfies SceneInput<{ admin: typeof admin }>[];
