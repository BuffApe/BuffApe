// Draft P3's shared parts: the Content place's page with its four tabs, a piece's name as data,
// and the live-usage line every block and kind shows.
import type { CSSProperties, ReactNode } from 'react';
import { Badge } from '../../../packages/admin-shell/src/components/Badge.tsx';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Page } from '../../../packages/admin-shell/src/components/Page.tsx';
import { Tabs } from '../../../packages/admin-shell/src/components/Tabs.tsx';
import { D, Stack, small } from '../../../packages/admin-shell/src/workbench/studio/work/parts.tsx';
import { useP3T } from './content-p3-words.ts';
import { studioLater } from './studio-later-sample.ts';

export type P3Tab = 'pieces' | 'kinds' | 'blocks' | 'templates';

/** The Content place: its title, its tabs (once a piece is in), and the page under them. */
export function ContentPage({
  tab,
  crumbs = [],
  title,
  sub,
  actions,
  children,
}: {
  tab?: P3Tab;
  crumbs?: readonly string[];
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useP3T();
  return (
    <Page
      crumbs={[studioLater.product.name, ...crumbs]}
      title={title ?? t('p3.place')}
      sub={sub ?? t('p3.lead')}
      actions={actions}
    >
      <Stack gap="var(--space-5)">
        {tab && (
          <Tabs
            label={t('p3.place')}
            value={tab}
            onChange={() => {}}
            tabs={[
              ['pieces', t('p3.tab.pieces')],
              ['kinds', t('p3.tab.kinds')],
              ['blocks', t('p3.tab.blocks')],
              ['templates', t('p3.tab.templates')],
            ]}
          />
        )}
        {children}
      </Stack>
    </Page>
  );
}

export function AddButton({ variant }: { variant?: 'secondary' }) {
  const t = useP3T();
  return (
    <Button icon="plus" variant={variant}>
      {t('p3.add')}
    </Button>
  );
}

/** How many live records use something: zero is said plainly, never hidden. */
export function Usage({
  live,
  drafts,
  noun,
}: {
  live: number;
  drafts: number;
  noun: 'page' | 'record';
}) {
  const t = useP3T();
  return (
    <Stack gap="0">
      <span
        style={{
          ...small,
          color: live ? 'var(--text-strong)' : 'var(--text-muted)',
          fontWeight: 'var(--weight-semibold)',
        }}
      >
        {t(noun === 'page' ? 'p3.usage.live' : 'p3.usage.liveRecords', { count: live })}
      </span>
      {drafts > 0 && <span style={small}>{t('p3.usage.drafts', { count: drafts })}</span>}
    </Stack>
  );
}

export function Version({ v }: { v: number | string }) {
  const t = useP3T();
  return <Badge>{t('p3.version', { v })}</Badge>;
}

/** A piece's or a block's own name: its catalog's words, shown as data. */
export function Name({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <D
      style={{
        fontWeight: 'var(--weight-semibold)',
        color: 'var(--text-strong)',
        ...style,
      }}
    >
      {children}
    </D>
  );
}

export const grid = (min: string): CSSProperties => ({
  display: 'grid',
  gap: 'var(--space-4)',
  gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}, 100%), 1fr))`,
});
