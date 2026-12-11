// AC5's scenes: the served frame around the Agents page, and, for a sheet scene, the install or
// update sheet opened from an added agent's row, or the warning before adding an agent that asks
// unreliably. Taps do nothing; no API calls.
import { useT } from '@buffcore/i18n/react';
import { studioActions } from '../../../packages/admin-shell/src/workbench/app/actions.ts';
import { roleRows } from '../../../packages/admin-shell/src/workbench/app/agents.ts';
import { frameProps } from '../../../packages/admin-shell/src/workbench/app/frame.ts';
import { LevelChoiceContext } from '../../../packages/admin-shell/src/workbench/app/level-choice.tsx';
import { useDarkMode } from '../../../packages/admin-shell/src/workbench/studio/frame/layout.ts';
import { StudioFrame } from '../../../packages/admin-shell/src/workbench/studio/frame/StudioFrame.tsx';
import { AgentAddWarning } from '../../../packages/admin-shell/src/workbench/studio/loop/AgentAddWarning.tsx';
import { AgentSetupSheet } from '../../../packages/admin-shell/src/workbench/studio/loop/AgentAvailabilityView.tsx';
import { AgentsPage } from '../../../packages/admin-shell/src/workbench/studio/loop/AgentsPage.tsx';
import {
  type AcpSheet,
  acpRows,
  acpSheetRow,
  acpState,
  SHEET_NEED,
} from './studio-acp-agents-data.ts';

const tap = () => {};
const actions = studioActions(async () => undefined);

/**
 * `sheet`: the added agent whose sheet is open, `name` its name as the sheet says it; `windows`:
 * this computer runs Windows (Kiro's sheet says it isn't available there); `warn`: the agent whose
 * warning is open, before it is added; `none`: nothing added yet.
 */
export function StudioAcpAgents({
  sheet,
  name,
  windows,
  warn,
  none,
}: {
  sheet?: AcpSheet;
  name?: string;
  windows?: boolean;
  warn?: string;
  none?: boolean;
}) {
  const t = useT();
  const dark = useDarkMode();
  const state = acpState(none ? [] : undefined);
  const os = windows ? 'win32' : 'darwin';
  const agents = acpRows(os, none ? [] : undefined);
  const frame = frameProps(state, {
    t,
    page: 'agents',
    dark,
    panelOpen: true,
    onGo: tap,
    onDark: tap,
    onPanel: tap,
    onSend: tap,
    actions,
  });
  frame.rail = { form: 'places' };
  const open = sheet && acpSheetRow(sheet, os);
  return (
    <LevelChoiceContext
      value={{ proposed: 'review', committed: 'review', effective: 'review', status: 'saved' }}
    >
      <StudioFrame {...frame}>
        <AgentsPage
          review={{ on: true, onChange: tap }}
          sample={{ product: frame.product, agents, roles: roleRows(state) }}
          onSet={tap}
          onHelp={tap}
          onAdd={tap}
          onChoose={tap}
        />
        {open && sheet && (
          <AgentSetupSheet
            agent={{ ...open, name: name ?? open.name }}
            need={SHEET_NEED[sheet]}
            check="idle"
            onCheck={tap}
            onClose={tap}
          />
        )}
        {warn && <AgentAddWarning name={warn} onOk={tap} onCancel={tap} />}
      </StudioFrame>
    </LevelChoiceContext>
  );
}
