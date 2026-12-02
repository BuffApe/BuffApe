// The critique as its own turn (0.8.43): after a passing full snapshot a fresh agent writes
// design/critique.md. The Prototype page says while it runs, then names the file it wrote.
import type { FreshCritique } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Panel } from '../../../components/Panel.tsx';
import { captionText } from '../../../components/styles.ts';
import { Path } from './parts.tsx';

export function CritiqueNote({ critique }: { critique: FreshCritique }) {
  const t = useT();
  return (
    <Panel title={t('studio.fresh.critique.title')}>
      {critique.state === 'running' && (
        <p role="status" style={{ margin: 0 }}>
          {t('studio.fresh.critique.running')}
        </p>
      )}
      {critique.state === 'done' && critique.file && (
        <p role="status" style={{ margin: 0, overflowWrap: 'anywhere' }}>
          {t('studio.fresh.critique.done')} <Path>{critique.file}</Path>
        </p>
      )}
      {critique.state === 'failed' && (
        <p role="status" style={{ margin: 0 }}>
          {t('studio.fresh.critique.failed')}
        </p>
      )}
      {critique.seconds !== undefined && (
        <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
          {t('studio.fresh.turn', { agent: critique.agent, seconds: critique.seconds })}
        </p>
      )}
    </Panel>
  );
}
