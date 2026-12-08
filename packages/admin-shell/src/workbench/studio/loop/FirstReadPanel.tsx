// The Brief page's first read of the files a person brought: what the agent understood, what
// conflicts, what is missing, each point with the files it came from, then its first questions.
// Every word here is the agent's or a file's name: rendered as text, never as markup.
import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../../components/Chip.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { FirstRead, FirstReadLine } from '../../app/first-read.ts';

const heading = {
  ...bodyText,
  fontWeight: 'var(--weight-semibold)',
  margin: 0,
  color: 'var(--text-strong)',
};

function Sources({ sources }: { sources: readonly string[] }) {
  if (!sources.length) return null;
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}>
      {sources.map((source) => (
        <Chip key={source} size="sm" icon="file-text">
          <span translate="no">{source}</span>
        </Chip>
      ))}
    </span>
  );
}

function Lines({
  title,
  lines,
  ordered,
}: {
  title: string;
  lines: readonly FirstReadLine[];
  ordered?: boolean;
}) {
  if (!lines.length) return null;
  const List = ordered ? 'ol' : 'ul';
  return (
    <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <h3 style={heading}>{title}</h3>
      <List
        style={{
          margin: 0,
          paddingInlineStart: 'var(--space-5)',
          display: 'grid',
          gap: 'var(--space-3)',
        }}
      >
        {lines.map((line, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: an agent may repeat a line; its place is its identity
          <li key={at} style={{ ...bodyText, display: 'grid', gap: 'var(--space-1)' }}>
            <span>{line.text}</span>
            <Sources sources={line.sources} />
          </li>
        ))}
      </List>
    </section>
  );
}

export function FirstReadPanel({ read, agent }: { read: FirstRead; agent: string }) {
  const t = useT();
  return (
    <Panel title={t('studio.files.read.title')}>
      <div style={{ display: 'grid', gap: 'var(--space-5)' }}>
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t('studio.files.read.from', { agent })}
        </span>
        <Lines title={t('studio.files.read.understood')} lines={read.understood} />
        <Lines title={t('studio.files.read.conflicts')} lines={read.conflicts} />
        <Lines title={t('studio.files.read.missing')} lines={read.missing} />
        <section style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <Lines title={t('studio.files.read.questions')} lines={read.questions} ordered />
          <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
            {t('studio.files.read.answer')}
          </span>
        </section>
      </div>
    </Panel>
  );
}
