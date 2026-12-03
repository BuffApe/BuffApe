// Must have and Not now, side by side: the first few of each, then how many more the brief holds
// and the button that opens the section whole. A list the brief does not have is left out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Icon } from '../../../components/Icon.tsx';
import {
  briefHeading,
  briefMuted,
  briefText,
  hairline,
  plainList,
  RestLine,
} from './BriefSection.tsx';
import type { BriefDoc, BriefShort } from './types.ts';

/** How many of each list the page shows before "N more". */
export const SHOWN = { must: 4, later: 3 } as const;

function Column({
  title,
  items,
  total,
  mark,
  muted,
  onRead,
}: {
  title: string;
  items: readonly string[];
  total: number;
  mark: ReactNode;
  muted?: boolean;
  onRead?: () => void;
}) {
  const t = useT();
  const shown = items.slice(0, SHOWN[muted ? 'later' : 'must']);
  const rest = total - shown.length;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)', alignContent: 'start', minWidth: 0 }}>
      <h2 style={briefHeading}>{title}</h2>
      <ul style={plainList}>
        {shown.map((item, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the brief's own items, in order; two may match
            key={i}
            style={{ ...(muted ? briefMuted : briefText), display: 'flex', gap: 'var(--space-2)' }}
          >
            {mark}
            <span style={{ minWidth: 0 }}>{item}</span>
          </li>
        ))}
      </ul>
      <RestLine
        rest={rest > 0 ? t('studio.loop.brief.more', { count: rest }) : undefined}
        action={
          rest > 0 && !muted
            ? t('studio.loop.brief.readAllOf', { count: total })
            : t('studio.loop.brief.readMore')
        }
        label={t('studio.loop.brief.readMoreAbout', { section: title })}
        onClick={onRead}
      />
    </div>
  );
}

export function BriefLists({
  brief,
  first,
  onRead,
}: {
  brief: BriefDoc;
  first?: boolean;
  onRead?: (key: BriefShort, title: string) => void;
}) {
  const t = useT();
  const must = brief.must ?? [];
  const later = brief.later ?? [];
  if (!must.length && !later.length) return null;
  const opener = (key: 'must' | 'later', title: string) =>
    onRead && brief.read?.[key] ? () => onRead(key, title) : undefined;
  return (
    <section
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 16rem), 1fr))',
        gap: 'var(--space-5)',
        paddingBlock: 'var(--space-5)',
        ...(first ? { paddingBlockStart: 0 } : { borderBlockStart: hairline }),
      }}
    >
      {must.length > 0 && (
        <Column
          title={t('studio.loop.brief.must')}
          items={must}
          total={Math.max(brief.mustCount ?? 0, must.length)}
          mark={
            <span
              style={{
                color: 'var(--success-ink)',
                display: 'flex',
                paddingBlockStart: 'var(--space-1)',
              }}
            >
              <Icon name="check" size="var(--icon-sm)" />
            </span>
          }
          onRead={opener('must', t('studio.loop.brief.must'))}
        />
      )}
      {later.length > 0 && (
        <Column
          title={t('studio.loop.brief.later')}
          items={later}
          total={Math.max(brief.laterCount ?? 0, later.length)}
          mark={
            <span
              aria-hidden
              style={{
                flexShrink: 0,
                inlineSize: 'var(--space-2)',
                blockSize: 'var(--border-width-hairline)',
                marginBlockStart: 'calc(var(--line-height-body) / 2)',
                marginInline: 'var(--space-1)',
                background: 'var(--text-subtle)',
              }}
            />
          }
          muted
          onRead={opener('later', t('studio.loop.brief.later'))}
        />
      )}
    </section>
  );
}
