// The Brief's "Not this project": the lines the owner never wants, in their words. Adding one goes
// through the Brief chat (the agent edits plan/not-this.md; Save keeps it), so there is no write here.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';
import { Path, row } from './parts.tsx';

export interface NotThisCardProps {
  lines: readonly string[];
  /** A line being typed at the start (a scene or a test). */
  typing?: string;
  onAdd?: (line: string) => void;
}

export function NotThisCard({ lines, typing = '', onAdd }: NotThisCardProps) {
  const t = useT();
  const [draft, setDraft] = useState(typing);
  const line = draft.trim();
  const add = () => {
    if (!line) return;
    onAdd?.(line);
    setDraft('');
  };
  return (
    <Panel title={t('studio.start.not.title')}>
      <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
        {t('studio.start.not.lead')}
      </p>
      {lines.length ? (
        <ul
          style={{
            ...bodyText,
            margin: 0,
            paddingInlineStart: 'var(--space-5)',
            display: 'grid',
            gap: 'var(--space-2)',
          }}
        >
          {lines.map((text, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the owner's own lines, in file order; two may match
            <li key={i} translate="no" style={{ overflowWrap: 'anywhere' }}>
              {text}
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ ...bodyText, margin: 0 }}>{t('studio.start.not.empty')}</p>
      )}
      <div style={{ ...row, alignItems: 'flex-end' }}>
        <TextField
          label={t('studio.start.not.field')}
          value={draft}
          onChange={setDraft}
          style={{ flex: '1 1 12rem' }}
        />
        <Button variant="secondary" disabled={!onAdd || !line} onClick={add}>
          {t('studio.start.not.add')}
        </Button>
      </div>
      <span style={captionText}>{t('studio.start.not.note')}</span>
      <Path>plan/not-this.md</Path>
    </Panel>
  );
}
