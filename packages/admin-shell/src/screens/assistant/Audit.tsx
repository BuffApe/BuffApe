// The audit of a plan that has run: one line for each step, in the order it ran. A view: props
// in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { AssistantAuditLine } from './types.ts';

export function Audit({ lines }: { lines: readonly AssistantAuditLine[] }) {
  const t = useT();
  const f = useFormat();
  if (lines.length === 0) return null;
  return (
    <Panel title={t('admin.assistant.auditTitle')}>
      <ul
        style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-3)' }}
      >
        {lines.map((l) => (
          <li key={`${l.stepId}-${l.at}`} style={{ display: 'grid', gap: 'var(--space-1)' }}>
            <span style={captionText}>{f.dateTime(l.at)}</span>
            <span style={{ ...bodyText, color: 'var(--text-strong)' }}>{l.text}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
