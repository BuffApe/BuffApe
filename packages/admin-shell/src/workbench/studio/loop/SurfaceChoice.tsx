// Structure's "Which surface comes first?": the width the comp, the snapshot and the critique judge
// first. The answer lives in `plan/structure.md`'s header (`Surface:`); absent, desktop.
import type { FirstSurface } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Choice } from '../../../components/Choice.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';

export function SurfaceChoice({
  surface,
  drafted,
  onSurface,
}: {
  surface?: FirstSurface;
  /** Whether `plan/structure.md` exists: the answer is kept in it. */
  drafted: boolean;
  onSurface?: (surface: FirstSurface) => void;
}) {
  const t = useT();
  return (
    <Panel>
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.structure.surface.help')}</p>
      <Choice
        label={t('studio.structure.surface.question')}
        value={surface ?? 'desktop'}
        disabled={!drafted || !onSurface}
        onChange={(value) => onSurface?.(value)}
        options={[
          {
            value: 'desktop',
            label: t('studio.structure.surface.desktop'),
            help: t('studio.structure.surface.desktopHelp'),
          },
          {
            value: 'phone',
            label: t('studio.structure.surface.phone'),
            help: t('studio.structure.surface.phoneHelp'),
          },
        ]}
      />
      {!drafted && (
        <p style={{ ...captionText, margin: 0 }}>{t('studio.structure.surface.first')}</p>
      )}
    </Panel>
  );
}
