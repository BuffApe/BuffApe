// The Operations and AI views for prototype scenes: Kill switches as the console shows it (with the
// banner while any switch is off), asking before a change (the `apps` switch with its "back by",
// v0.6), another screen under the banner, and Status (v0.6). Development only: exported through
// `@buffcore/admin-shell/prototype`.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { AiCallsView, type AiCallsViewProps } from '../ai/AiCallsView.tsx';
import { AppsSwitchDialog, type BackByChoice } from './AppsSwitchDialog.tsx';
import { useSwitchConfirms } from './confirms.ts';
import { KillSwitchesView, type KillSwitchesViewProps } from './KillSwitchesView.tsx';
import { SwitchesOff } from './SwitchesOff.tsx';

export { CallDetailView } from '../ai/CallDetailView.tsx';
export { StatusView, type StatusViewProps } from './StatusView.tsx';
export type * from './status-types.ts';
export { AiCallsView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

/** Kill switches in the console: the banner over it while any switch is off. */
export function KillSwitchesConsole(props: KillSwitchesViewProps) {
  return (
    <SwitchesOff off={props.switches.filter((s) => s.off)}>
      <KillSwitchesView {...props} />
    </SwitchesOff>
  );
}

/** Kill switches asking before the switch `ask` goes off (or back on, when it is off). */
export function KillSwitchesAsking({ ask, ...page }: KillSwitchesViewProps & { ask: string }) {
  const confirms = useSwitchConfirms();
  const row = page.switches.find((s) => s.key === ask);
  const words = row && (row.off ? confirms.on(row) : confirms.off(row));
  return (
    <KillSwitchesConsole
      {...page}
      overlay={
        words && (
          <ConfirmDialog
            title={words.title}
            changes={words.changes}
            ok={words.ok}
            {...(words.undo ? { undo: words.undo } : {})}
            {...(words.danger ? { danger: true } : {})}
            onOk={noop}
            onCancel={noop}
          />
        )
      }
    />
  );
}

/** Another screen while a switch is off: AI › Calls under the banner, with a way to the switches. */
export function AiCallsSwitchedOff({
  off,
  ...page
}: AiCallsViewProps & { off: readonly SwitchRow[] }) {
  return (
    <SwitchesOff off={off} onOpen={noop}>
      <AiCallsView {...page} />
    </SwitchesOff>
  );
}

/** Kill switches asking before the `apps` switch goes off (maintenance), with its "back by". */
export function AppsSwitchAsking({
  backBy,
  now,
  ...page
}: KillSwitchesViewProps & { backBy: BackByChoice; now: string }) {
  return (
    <KillSwitchesConsole
      {...page}
      overlay={
        <AppsSwitchDialog backBy={backBy} onBackBy={noop} now={now} onOk={noop} onCancel={noop} />
      }
    />
  );
}
