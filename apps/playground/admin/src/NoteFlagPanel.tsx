// The playground's panel on a Notes flag: the note that raised it, with the matching phrase marked.
// A product shows the moment in context this way, with
// `createAdmin({ inboxKinds: { flag: { Panel } } })`; the screen (S29) reads the note by the flag's
// ref. A view: props in, UI out.
import { Panel, useFormat } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';

export interface NoteFlagPanelProps {
  /** The note's text, and the phrase in it that raised the flag. */
  text: string;
  phrase: string;
  writtenAt: string;
}

export function NoteFlagPanel({ text, phrase, writtenAt }: NoteFlagPanelProps) {
  const t = useT();
  const f = useFormat();
  const at = phrase ? text.toLowerCase().indexOf(phrase.toLowerCase()) : -1;
  return (
    <Panel title={t('playground.flag.note')}>
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {at < 0 ? (
          text
        ) : (
          <>
            {text.slice(0, at)}
            <mark
              style={{ background: 'var(--attention-tint-strong)', color: 'var(--text-strong)' }}
            >
              {text.slice(at, at + phrase.length)}
            </mark>
            {text.slice(at + phrase.length)}
          </>
        )}
      </p>
      <span style={{ fontSize: 'var(--font-size-caption)', color: 'var(--text-muted)' }}>
        {t('playground.flag.written', { date: f.dateTime(writtenAt) })}
      </span>
    </Panel>
  );
}
