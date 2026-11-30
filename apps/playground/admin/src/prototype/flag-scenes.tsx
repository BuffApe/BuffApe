// The flag's page with the playground's own panel in its slot, for the prototype's scenes.
import { FlagScene, type FlagSceneProps } from '@buffcore/admin-shell/prototype';
import { NoteFlagPanel, type NoteFlagPanelProps } from '../NoteFlagPanel.tsx';

export function FlagWithNote({
  note,
  ...flag
}: Omit<FlagSceneProps, 'panel'> & { note: NoteFlagPanelProps }) {
  return <FlagScene {...flag} panel={<NoteFlagPanel {...note} />} />;
}
