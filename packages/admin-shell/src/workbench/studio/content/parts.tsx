// The Content place's shared parts: its page with the four tabs, the live-usage line every block,
// kind and piece shows (zero said plainly, never hidden), a version, a piece's name, and cards.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Page } from '../../../components/Page.tsx';
import { Tabs } from '../../../components/Tabs.tsx';
import { D, hairline, Stack, small } from '../work/parts.tsx';
import type { Usage } from './types.ts';

export type ContentTab = 'pieces' | 'kinds' | 'blocks' | 'templates';
export const TABS: readonly ContentTab[] = ['pieces', 'kinds', 'blocks', 'templates'];

export function ContentPage({
  product,
  tab,
  onTab,
  crumbs = [],
  title,
  sub,
  actions,
  children,
}: {
  product: string;
  tab?: ContentTab;
  onTab?: (tab: ContentTab) => void;
  crumbs?: readonly string[];
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Page
      crumbs={[product, ...crumbs]}
      title={title ?? t('studio.frame.page.content')}
      sub={sub ?? t('studio.content.lead')}
      actions={actions}
    >
      <Stack gap="var(--space-5)">
        {tab && (
          <Tabs
            label={t('studio.frame.page.content')}
            value={tab}
            onChange={onTab}
            tabs={TABS.map((id) => [id, t(`studio.content.tab.${id}`)] as const)}
          />
        )}
        {children}
      </Stack>
    </Page>
  );
}

/** How many live records use something, and drafts after when there are any. */
export function UsageLine({ usage, noun }: { usage: Usage; noun: 'page' | 'record' }) {
  const t = useT();
  return (
    <Stack gap="0">
      <span
        style={{
          ...small,
          color: usage.live ? 'var(--text-strong)' : 'var(--text-muted)',
          fontWeight: 'var(--weight-semibold)',
        }}
      >
        {t(noun === 'page' ? 'studio.content.usage.live' : 'studio.content.usage.liveRecords', {
          count: usage.live,
        })}
      </span>
      {usage.drafts > 0 && (
        <span style={small}>{t('studio.content.usage.drafts', { count: usage.drafts })}</span>
      )}
    </Stack>
  );
}

export function Version({ v, tone }: { v: number | string; tone?: 'attention' }) {
  const t = useT();
  return <Badge tone={tone}>{t('studio.content.version', { v })}</Badge>;
}

/** A piece's name in the studio's words, or its key for a piece BuffCore doesn't know. */
export function usePieceName() {
  const t = useT();
  return (key: string) =>
    ['docs', 'blog', 'site', 'publish'].includes(key) ? t(`studio.content.piece.${key}`) : key;
}

/** A name a piece or the product gave: shown as data. */
export function Name({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <D style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--text-strong)', ...style }}>
      {children}
    </D>
  );
}

export const grid = (min: string): CSSProperties => ({
  display: 'grid',
  gap: 'var(--space-4)',
  gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}, 100%), 1fr))`,
});

/** A card: a scene above, its words below. */
export const card: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  border: hairline,
  borderRadius: 'var(--radius-panel)',
  background: 'var(--surface-sunken)',
  overflow: 'hidden',
};

export const cardFoot: CSSProperties = {
  display: 'grid',
  gap: 'var(--space-2)',
  padding: 'var(--space-4)',
  borderBlockStart: hairline,
};

export const sceneBox: CSSProperties = {
  padding: 'var(--space-4)',
  background: 'var(--surface-card)',
  minHeight: '7.5rem',
};
