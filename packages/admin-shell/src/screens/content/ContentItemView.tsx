// One content item: what it is, the content of its draft (or what is live), its other languages
// and its history. The one primary action is "Edit draft". A view: props in, UI out.
import type {
  ContentItemDetail,
  ContentItemRow,
  ContentVersionRow,
} from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Badge } from '../../components/Badge.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import { Section } from '../people/Section.tsx';
import { ItemLanguages } from './ItemLanguages.tsx';
import {
  BackButton,
  ContentBlock,
  type Kinds,
  shownAs,
  useItemName,
  useKindName,
} from './labels.tsx';
import type { SetLink } from './types.ts';
import { VersionHistory } from './VersionHistory.tsx';

/** The version the item page shows: its draft, else what is live, else the newest. */
export function shownVersion(item: ContentItemDetail): ContentVersionRow | undefined {
  const byId = (id: string | null) => item.versions.find((v) => v.id === id);
  return byId(item.draftVersionId) ?? byId(item.liveVersionId) ?? item.versions[0];
}

export interface ContentItemViewProps {
  item: ContentItemDetail;
  kinds: Kinds;
  /** The content of the version `shownVersion` picks. */
  content?: unknown;
  /** Loading or an error, in place of the content. */
  contentState?: ReactNode;
  /** The sets this item's versions are in, by set ID. */
  sets: Readonly<Record<string, SetLink>>;
  /** The same kind and key in every language, this item included (it says if this one is outdated). */
  languages: readonly ContentItemRow[];
  /** Languages it can still be translated into; none hides "Add a language". */
  newLanguages: readonly string[];
  names: Names;
  onBack: () => void;
  onEdit: () => void;
  onCompare: () => void;
  /** Opens a version beside the one shown. */
  onVersion: (versionId: string) => void;
  onOpenItem: (itemId: string) => void;
  onAddLanguage: () => void;
  /**
   * Opens where the shown version came from (the `generation` feature): its run, profiles, checks,
   * AI QA and approver. Nothing is offered without it.
   */
  onProvenance?: (() => void) | undefined;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function ContentItemView({
  item,
  kinds,
  content,
  contentState,
  sets,
  languages,
  newLanguages,
  names,
  onBack,
  onEdit,
  onCompare,
  onVersion,
  onOpenItem,
  onAddLanguage,
  onProvenance,
  notice,
  overlay,
}: ContentItemViewProps) {
  const t = useT();
  const f = useFormat();
  const kindName = useKindName(kinds);
  const itemName = useItemName(kinds);
  const live = item.versions.find((v) => v.id === item.liveVersionId);
  const draft = item.versions.find((v) => v.id === item.draftVersionId);
  const shown = shownVersion(item);
  const draftSet = draft?.setId ? sets[draft.setId] : undefined;
  // A draft in a set under review can't change until the set is sent back.
  const locked = draftSet?.state === 'in_review';
  const source = item.sourceItemId ? languages.find((l) => l.id === item.sourceItemId) : undefined;
  const outdated = languages.find((l) => l.id === item.id)?.outdated;
  const canTranslate = !item.sourceItemId && Boolean(live) && newLanguages.length > 0;

  return (
    <Page
      audit={false}
      title={itemName(item)}
      sub={f.language(item.locale)}
      actions={
        <>
          <BackButton label={t('admin.content.items.back')} onBack={onBack} />
          {canTranslate && (
            <Button variant="secondary" icon="globe" onClick={onAddLanguage}>
              {t('admin.content.addLanguage.action')}
            </Button>
          )}
        </>
      }
      actionBar={
        <ActionBar
          secondary={
            item.versions.length > 1 && (
              <Button variant="secondary" icon="layers" onClick={onCompare}>
                {t('admin.content.compare.action')}
              </Button>
            )
          }
          primary={
            <Button icon="pencil" disabled={locked} onClick={onEdit}>
              {t('admin.content.edit.action')}
            </Button>
          }
        />
      }
    >
      {notice}
      {outdated && (
        <Banner tone="attention" icon="refresh-cw" title={t('admin.content.item.outdated')}>
          {t('admin.content.item.outdatedBody', {
            language: source ? f.language(source.locale) : '',
          })}
        </Banner>
      )}
      {locked && draftSet && (
        <Banner tone="info" title={t('admin.content.item.inReview')}>
          {t('admin.content.item.inReviewBody', { title: draftSet.title })}
        </Banner>
      )}
      <Panel>
        <KV
          items={[
            [
              t('admin.content.field.key'),
              <span key="key" style={monoText}>
                {item.key}
              </span>,
            ],
            [t('admin.content.field.kind'), kindName(item.kind)],
            [t('admin.content.field.language'), f.language(item.locale)],
            ...(source
              ? [[t('admin.content.field.translates'), f.language(source.locale)] as const]
              : []),
            [
              t('admin.content.field.live'),
              live
                ? t('admin.content.item.liveSince', {
                    version: live.versionNo,
                    date: live.publishedAt ? f.dateTime(live.publishedAt) : '',
                  })
                : t('admin.content.items.nothingLive'),
            ],
            [
              t('admin.content.field.draft'),
              draft
                ? draftSet
                  ? t('admin.content.item.draftInSet', {
                      version: draft.versionNo,
                      title: draftSet.title,
                    })
                  : t('admin.content.item.draftAlone', { version: draft.versionNo })
                : t('admin.common.none'),
            ],
          ]}
        />
      </Panel>
      {shown && (
        <Panel
          title={t(`admin.content.item.shown.${shown.state}`, { version: shown.versionNo })}
          action={
            <>
              {shown.editedByHand && (
                <Badge icon="pencil">{t('admin.content.version.byHand')}</Badge>
              )}
              {onProvenance && (
                <Button size="sm" variant="ghost" icon="shield-check" onClick={onProvenance}>
                  {t('admin.generation.provenance.action')}
                </Button>
              )}
            </>
          }
        >
          {!draft && (
            <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
              {t('admin.content.item.noDraft')}
            </span>
          )}
          {contentState ?? (
            <ContentBlock
              kind={kinds[item.kind]}
              content={content}
              {...shownAs(item, shown)}
              label={t('admin.content.contentOf', { key: item.key, version: shown.versionNo })}
            />
          )}
        </Panel>
      )}
      {languages.length > 1 && (
        <Section title={t('admin.content.item.languages')}>
          <ItemLanguages languages={languages} current={item.id} onOpen={onOpenItem} />
        </Section>
      )}
      <Section title={t('admin.content.item.history')}>
        <VersionHistory versions={item.versions} sets={sets} names={names} onVersion={onVersion} />
      </Section>
      {overlay}
    </Page>
  );
}
