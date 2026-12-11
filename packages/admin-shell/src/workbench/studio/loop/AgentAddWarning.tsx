// Adding an agent that asks unreliably: only after a plain warning. Once added, the
// studio still checks every turn's changes, and the agent can be removed here at any time.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../../components/ConfirmDialog.tsx';
import { bodyText } from '../../../components/styles.ts';

export function AgentAddWarning({
  name,
  onOk,
  onCancel,
}: {
  name: string;
  onOk: () => unknown;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <ConfirmDialog
      title={t('studio.loop.agents.addWarn.title', { name })}
      changes={[t('studio.loop.agents.addWarn.what', { name })]}
      recorded={false}
      ok={t('studio.loop.agents.addWarn.ok')}
      onOk={onOk}
      onCancel={onCancel}
    >
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-strong)' }}>
        {t('studio.loop.agents.addWarn.warning')}
      </p>
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.loop.agents.addWarn.autopilot')}</p>
      <p style={{ ...bodyText, margin: 0 }}>{t('studio.loop.agents.addWarn.anyTime')}</p>
    </ConfirmDialog>
  );
}
