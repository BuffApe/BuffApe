// One set from the Content side: its facts and drafts, and the action its state allows. Drafting:
// add drafts and submit for review. In review: open the review in the Inbox. Live: roll back.
// A view: props in, UI out.
import type { ContentSetDetail } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { EmptyState } from '../../components/states.tsx';
import { useFormat } from '../../hooks.ts';
import type { Names } from '../inbox/labels.ts';
import { SetFacts } from '../inbox/SetFacts.tsx';
import type { SetVersion } from '../inbox/types.ts';
import { Section } from '../people/Section.tsx';
import { BackButton, type Kinds } from './labels.tsx';
import { SetVersions } from './SetVersions.tsx';

export interface ContentSetViewProps {
  set: ContentSetDetail;
  kinds: Kinds;
  names: Names;
  onBack: () => void;
  onOpenItem: (itemId: string) => void;
  /** Opens the sheet for adding drafts. */
  onAddDrafts: () => void;
  onRemove: (version: SetVersion) => void;
  onSubmit: () => void;
  onRollBack: () => void;
  /** Opens the set's review in the Inbox. */
  onOpenReview: () => void;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function ContentSetView({
  set,
  kinds,
  names,
  onBack,
  onOpenItem,
  onAddDrafts,
  onRemove,
  onSubmit,
  onRollBack,
  onOpenReview,
  notice,
  overlay,
}: ContentSetViewProps) {
  const t = useT();
  const f = useFormat();
  const count = set.versions.length;
  const drafting = set.state === 'drafting';
  // A set rolls back only while all its versions are still the live ones.
  const stillLive = set.versions.every((v) => v.liveVersionId === v.id);

  const actionBar = drafting ? (
    <ActionBar
      secondary={
        <Button variant="secondary" icon="plus" onClick={onAddDrafts}>
          {t('admin.content.addDrafts.action')}
        </Button>
      }
      status={set.note ? t('admin.content.set.sentBack') : t('admin.content.set.count', { count })}
      primary={
        <Button icon="inbox" disabled={count === 0} onClick={onSubmit}>
          {t('admin.content.submit.action')}
        </Button>
      }
    />
  ) : set.state === 'published' && stillLive ? (
    <ActionBar
      status={
        set.publishedAt && t('admin.inbox.set.liveSince', { date: f.dateTime(set.publishedAt) })
      }
      primary={
        <Button variant="danger" icon="rotate-ccw" onClick={onRollBack}>
          {t('admin.inbox.rollBack.action')}
        </Button>
      }
    />
  ) : undefined;

  return (
    <Page
      audit={false}
      title={set.title}
      sub={t('admin.content.set.sub')}
      actions={<BackButton label={t('admin.content.sets.back')} onBack={onBack} />}
      actionBar={actionBar}
    >
      {notice}
      {set.state === 'in_review' && (
        <Banner
          tone="info"
          icon="inbox"
          title={t('admin.content.set.inReview')}
          action={
            <Button size="sm" variant="secondary" onClick={onOpenReview}>
              {t('admin.content.set.openReview')}
            </Button>
          }
        >
          {t('admin.content.set.inReviewBody')}
        </Banner>
      )}
      {set.state === 'published' && (
        <Banner tone={stillLive ? 'success' : 'info'} title={t('admin.inbox.set.banner.published')}>
          {stillLive
            ? t('admin.inbox.set.banner.publishedBody')
            : t('admin.inbox.set.banner.publishedSuperseded')}
        </Banner>
      )}
      {set.state === 'rolled_back' && (
        <Banner tone="attention" title={t('admin.inbox.set.banner.rolledBack')}>
          {t('admin.inbox.set.banner.rolledBackBody')}
        </Banner>
      )}
      <SetFacts set={set} kinds={kinds} names={names} />
      <Section title={t('admin.inbox.set.items')}>
        {count === 0 ? (
          <EmptyState icon="layers" title={t('admin.content.set.empty')}>
            {t('admin.content.set.emptyBody')}
          </EmptyState>
        ) : (
          <SetVersions
            versions={set.versions}
            kinds={kinds}
            onOpenItem={onOpenItem}
            onRemove={drafting ? onRemove : undefined}
          />
        )}
      </Section>
      {overlay}
    </Page>
  );
}
