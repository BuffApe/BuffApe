import type { SceneInput } from '@buffcore/config';
import { useT } from '@buffcore/i18n/react';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import {
  StructurePage,
  type StructurePlan,
} from '../../../packages/admin-shell/src/workbench/studio/loop/StructurePage.tsx';
import { stepState } from '../../../packages/admin-shell/src/workbench/studio/loop/step-state.ts';
import type { StudioProduct } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type * as admin from '../admin/src/prototype/views.ts';

const tap = () => {};
const sample: StructurePlan = {
  rows: [
    { section: 'Notes', screen: '/notes', who: 'members', place: 'app', main: true },
    { section: 'Starred', screen: '/starred', who: 'members', place: 'app', main: true },
    { section: 'Notebooks', screen: '/notebooks', who: 'members', place: 'app', main: true },
    { section: 'Shared', screen: '/shared', who: 'members', place: 'app', main: true },
    { section: 'Archive', screen: '/archive', who: 'members', place: 'app', main: false },
    { section: 'Settings', screen: '/settings', who: 'members', place: 'app', main: false },
    {
      section: 'Overview',
      screen: 'ConsoleOverview',
      who: 'operators',
      place: 'console',
      main: true,
    },
    {
      section: 'Settings',
      screen: 'ConsoleSettings',
      who: 'operators',
      place: 'console',
      main: true,
    },
    { section: 'Welcome', screen: '/welcome', who: 'visitors', place: 'public', main: false },
  ],
  notes: [
    'Note detail: inside Notes, Starred, Notebooks, Shared or Archive; Back to its list.',
    'Phone: first four + More when over five; wider: side rail.',
    'Wide lists: list beside detail; preserve the selected note on resize.',
  ],
};
type State = 'empty' | 'drafted' | 'saved' | 'missing' | 'duplicate' | 'long';
interface StructureSceneProps {
  product: StudioProduct;
  state: State;
  structure: StructurePlan | null;
  journeys: readonly { role: string; names: readonly string[] }[];
}

/** Saved review states of the real Structure page, with product-authored sample data. */
export function StudioStructure({ state, structure, journeys, product }: StructureSceneProps) {
  const t = useT();
  const dark = useDarkMode();
  const files = ['plan/structure.md'];
  const review =
    state === 'saved'
      ? { phase: 'saved' as const, files, candidates: files, other: [] }
      : undefined;
  const status = stepState('structure', state === 'saved' ? [] : files, review, !!structure);
  return (
    <StudioFrame
      product={product}
      level="guide"
      rail={{ form: 'loop', stage: 'structure' }}
      page="structure"
      dark={dark}
      onGo={tap}
      onDark={tap}
      onLevel={tap}
      onPanel={tap}
      onSend={tap}
      agent={{ name: 'Codex', about: t('studio.frame.page.structure'), messages: [] }}
    >
      <StructurePage
        agent="Codex"
        structure={structure}
        progress={status.progress}
        journeys={journeys}
        problem={
          state === 'missing'
            ? t('studio.structure.sampleMissing')
            : state === 'duplicate'
              ? t('studio.structure.sampleDuplicate')
              : undefined
        }
        draft={
          structure
            ? {
                save: {
                  state: state === 'saved' ? 'saved' : 'unsaved',
                  branch: product.branch,
                  files,
                },
                onSave: tap,
              }
            : undefined
        }
        onStart={tap}
        onNext={tap}
        onSurface={tap}
      />
    </StudioFrame>
  );
}

export const studioStructureScenes: SceneInput<{ admin: typeof admin }>[] = (
  ['empty', 'drafted', 'saved', 'missing', 'duplicate', 'long'] as const
).flatMap((state) =>
  [false, true].map((phone) => ({
    key: `studio-structure-${state}${phone ? '-phone' : ''}`,
    title: `Structure · ${state}${phone ? ' · phone' : ''}`,
    group: 'Workbench studio',
    surface: 'admin',
    view: 'StudioStructure',
    ...(phone ? { frame: 'phone' as const } : {}),
    props: {
      product: { name: 'Notes', branch: 'main', agent: { name: 'Codex', line: '' } },
      state,
      structure:
        state === 'empty'
          ? null
          : state === 'missing' || state === 'duplicate'
            ? { rows: [], notes: [] }
            : state === 'long'
              ? {
                  ...sample,
                  rows: sample.rows.map((row) => ({
                    ...row,
                    section: `${row.section} - Shared project notes and meeting records for the whole neighbourhood team`,
                  })),
                }
              : sample,
      journeys:
        state === 'empty'
          ? []
          : [{ role: 'Member', names: ['Write a note', 'Read a note', 'Find a starred note'] }],
    },
  })),
);
