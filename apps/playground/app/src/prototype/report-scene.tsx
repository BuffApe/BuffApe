// "Report a problem" over Settings, where the app offers it, for the prototype's scenes.

import { SettingsView, type SettingsViewProps } from '@buffcore/app-shell';
import { ReportProblemSheet, type ReportProblemSheetProps } from '@buffcore/app-shell/prototype';

export function ReportOnSettings({
  settings,
  ...sheet
}: ReportProblemSheetProps & { settings: SettingsViewProps }) {
  return (
    <>
      <SettingsView {...settings} />
      <ReportProblemSheet {...sheet} />
    </>
  );
}
