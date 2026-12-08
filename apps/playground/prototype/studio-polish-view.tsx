// The served studio, as `ape ui` draws it: the real frame from the facts (`frameProps`) around the
// served pages (`StudioPages`), with sample facts and taps that do nothing. No API calls.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { studioActions } from '../../../packages/admin-shell/src/workbench/app/actions.ts';
import { frameProps } from '../../../packages/admin-shell/src/workbench/app/frame.ts';
import { LevelChoiceContext } from '../../../packages/admin-shell/src/workbench/app/level-choice.tsx';
import { StudioPages } from '../../../packages/admin-shell/src/workbench/app/pages.tsx';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import type { StudioPage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type {
  BoardLanes,
  WorkUi,
} from '../../../packages/admin-shell/src/workbench/studio/work/types.ts';
import {
  initialWorkUi,
  WorkPage,
} from '../../../packages/admin-shell/src/workbench/studio/work/WorkPage.tsx';
import { boardPlan } from './studio-polish-board.ts';
import { type PolishLook, polishPage, polishState } from './studio-polish-data.ts';

const tap = () => {};
const actions = studioActions(async () => undefined);
const LANES: Partial<Record<PolishLook, BoardLanes>> = {
  board: 'milestone',
  'board-flat': 'none',
  'board-journey': 'journey',
};

/** Work as a board, opened on the look's lanes; the panel is closed to give the columns room. */
function Board({ lanes }: { lanes: BoardLanes }) {
  const [ui, onUi] = useState<WorkUi>({ ...initialWorkUi, mode: 'board', lanes });
  return <WorkPage plan={boardPlan()} ui={ui} onUi={onUi} onSelect={tap} />;
}

/** `language`: the settings sheet's language select, with this language chosen (S11's prototype). */
export function StudioPolish({ look, language }: { look: PolishLook; language?: string }) {
  const t = useT();
  const dark = useDarkMode();
  const state = polishState(look);
  const page = polishPage(look) as StudioPage;
  const lanes = LANES[look];
  const frame = frameProps(state, {
    t,
    page,
    dark,
    panelOpen: !lanes,
    onGo: tap,
    onDark: tap,
    onPanel: tap,
    onSend: tap,
    actions,
  });
  // As the served app does once a change has its own worktree: the product's places, not the loop.
  if (look !== 'plan-empty') frame.rail = { form: 'places' };
  if (language) frame.language = { value: language, onChange: tap };
  return (
    <LevelChoiceContext
      value={{ proposed: 'review', committed: 'review', effective: 'review', status: 'saved' }}
    >
      <StudioFrame {...frame} settingsOpen={look === 'settings'}>
        {lanes ? (
          <Board lanes={lanes} />
        ) : (
          <StudioPages state={state} page={page} actions={actions} />
        )}
      </StudioFrame>
    </LevelChoiceContext>
  );
}
