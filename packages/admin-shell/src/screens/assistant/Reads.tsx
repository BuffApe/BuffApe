// What the assistant looked at: each action it called to read, named, with what it found. Open
// while it works; folded to one line once a plan is proposed (details on demand).
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../components/Icon.tsx';
import type { IconName } from '../../components/icons.ts';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import type { AssistantRead } from './types.ts';

const ICON: Record<AssistantRead['state'], IconName> = {
  refused: 'circle-alert',
  done: 'circle-check',
  running: 'loader-circle',
  next: 'clock',
};
const INK: Record<AssistantRead['state'], string> = {
  refused: 'var(--error-ink)',
  done: 'var(--success-ink)',
  running: 'var(--info-ink)',
  next: 'var(--text-muted)',
};
const list = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-3)',
} as const;

function ReadRow({ read }: { read: AssistantRead }) {
  const t = useT();
  return (
    <li style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start' }}>
      <span style={{ color: INK[read.state], paddingBlockStart: 'var(--space-1)' }}>
        <Icon name={ICON[read.state]} />
      </span>
      <span style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0, flex: 1 }}>
        <span style={{ ...bodyText, color: 'var(--text-strong)' }}>{read.action}</span>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {read.found ?? t(`admin.assistant.read.${read.state}`)}
        </span>
        <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
          {read.actionKey}
        </span>
      </span>
    </li>
  );
}

/** The reads, as a panel while the assistant works and as a folded line afterwards. */
export function Reads({ reads, folded }: { reads: readonly AssistantRead[]; folded: boolean }) {
  const t = useT();
  if (reads.length === 0) return null;
  const items = (
    <ul style={list}>
      {reads.map((r) => (
        <ReadRow key={r.id} read={r} />
      ))}
    </ul>
  );
  if (folded) {
    return (
      <details>
        <summary style={{ ...captionText, cursor: 'pointer' }}>
          {t('admin.assistant.readsFolded', { count: reads.length })}
        </summary>
        <div style={{ paddingBlockStart: 'var(--space-3)' }}>{items}</div>
      </details>
    );
  }
  return (
    <Panel title={t('admin.assistant.readsTitle')}>
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t('admin.assistant.readsHelp')}
      </span>
      {items}
    </Panel>
  );
}
