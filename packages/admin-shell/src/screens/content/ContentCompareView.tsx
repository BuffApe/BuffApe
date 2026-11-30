// Two versions of an item side by side, each shown the kind's way (or as JSON). Read only: pick
// the two versions, nothing else. A view: props in, UI out.
import type { ContentItemDetail } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { Select } from '../../components/Select.tsx';
import { useFormat } from '../../hooks.ts';
import { BackButton, ContentBlock, type Kinds, shownAs, useItemName } from './labels.tsx';

/** One side: which version it shows, and its content once loaded. */
export interface CompareSide {
  versionId: string;
  content?: unknown;
}

export interface ContentCompareViewProps {
  item: ContentItemDetail;
  kinds: Kinds;
  /** The versions at the start and at the end. */
  start: CompareSide;
  end: CompareSide;
  onStart: (versionId: string) => void;
  onEnd: (versionId: string) => void;
  /** Loading or an error, in place of both contents. */
  state?: ReactNode;
  onBack: () => void;
}

export function ContentCompareView({
  item,
  kinds,
  start,
  end,
  onStart,
  onEnd,
  state,
  onBack,
}: ContentCompareViewProps) {
  const t = useT();
  const f = useFormat();
  const itemName = useItemName(kinds);
  const options = item.versions.map((v) => ({
    value: v.id,
    label: t('admin.content.version.option', {
      version: v.versionNo,
      state: t(`admin.content.version.state.${v.state}`),
    }),
  }));
  const loaded = !state && start.content !== undefined && end.content !== undefined;
  const same = loaded && JSON.stringify(start.content) === JSON.stringify(end.content);

  const side = (which: CompareSide, label: string, onPick: (id: string) => void) => {
    const version = item.versions.find((v) => v.id === which.versionId);
    return (
      <Panel>
        <Select label={label} value={which.versionId} options={options} onChange={onPick} />
        {state ??
          (version && (
            <ContentBlock
              kind={kinds[item.kind]}
              content={which.content}
              {...shownAs(item, version)}
              label={t('admin.content.contentOf', { key: item.key, version: version.versionNo })}
            />
          ))}
      </Panel>
    );
  };

  return (
    <Page
      audit={false}
      title={t('admin.content.compare.title')}
      sub={t('admin.content.compare.sub', {
        item: itemName(item),
        language: f.language(item.locale),
      })}
      actions={<BackButton label={t('admin.content.compare.back')} onBack={onBack} />}
    >
      {same && <Banner tone="info">{t('admin.content.compare.same')}</Banner>}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(20rem, 1fr))',
          gap: 'var(--space-4)',
          alignItems: 'start',
        }}
      >
        {side(start, t('admin.content.compare.start'), onStart)}
        {side(end, t('admin.content.compare.end'), onEnd)}
      </div>
    </Page>
  );
}
