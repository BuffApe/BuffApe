// A purpose's draft profile: its candidates, how it chooses among them, its instructions and
// limits; beside it, what is published now and what the class clears. A changed choice of models
// or instructions needs a replay comparison before it can be published, so the one action is to
// compare, then to publish. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { useFormat } from '../../hooks.ts';
import { BackButton } from '../content/labels.tsx';
import { Section } from '../people/Section.tsx';
import { DraftCandidates } from './DraftCandidates.tsx';
import { DraftSettings } from './DraftSettings.tsx';
import { CandidateList, TitleCode, useProfileWords } from './ProfileBits.tsx';
import { ClassFacts } from './ProfileHistoryView.tsx';
import type {
  Candidate,
  CatalogModel,
  ChoosePolicy,
  DraftChange,
  ProfileDraft,
  ProfileLimits,
} from './profile-types.ts';

export interface ProfileDraftViewProps {
  draft: ProfileDraft;
  catalog: readonly CatalogModel[];
  instructionVersions: readonly string[];
  onCandidates: (candidates: Candidate[]) => void;
  onChoose: (choose: ChoosePolicy) => void;
  onInstructions: (version: string) => void;
  onLimits: (limits: ProfileLimits) => void;
  /** Starts a replay comparison of the draft against the published version. */
  onCompare: () => void;
  onOpenComparison: () => void;
  /** The container asks first. */
  onPublish: () => void;
  onDiscard: () => void;
  onBack: () => void;
  /** What the last write said (a comparison refused, a save that failed). */
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** A changed runtime, choice of models or instructions can't be published without a comparison. */
export const NEEDS_REPLAY: readonly DraftChange[] = [
  'runtime',
  'candidates',
  'choose',
  'instructions',
];

/** What is published now, beside the draft. */
function PublishedFacts({ draft }: { draft: ProfileDraft }) {
  const t = useT();
  const words = useProfileWords();
  const p = draft.published;
  return (
    <Section title={t('admin.ai.profiles.nowPublished', { version: p.version })}>
      <KV
        items={[
          [t('admin.ai.profiles.candidates'), <CandidateList key="c" version={p} />],
          [t('admin.ai.profiles.choice'), words.choose(p)],
          [
            t('admin.ai.profiles.instructions'),
            t('admin.ai.profiles.instructionsVersion', { version: p.instructions }),
          ],
          [t('admin.ai.profiles.limitsLabel'), words.limits(p.limits)],
        ]}
      />
    </Section>
  );
}

export function ProfileDraftView({
  draft,
  catalog,
  instructionVersions,
  onCandidates,
  onChoose,
  onInstructions,
  onLimits,
  onCompare,
  onOpenComparison,
  onPublish,
  onDiscard,
  onBack,
  notice,
  overlay,
}: ProfileDraftViewProps) {
  const t = useT();
  const f = useFormat();
  const d = draft.draft;
  const replay = draft.replay;
  const compared = replay?.status === 'done';
  const needsReplay = draft.changes.some((c) => NEEDS_REPLAY.includes(c));
  const canPublish = draft.changes.length > 0 && (compared || !needsReplay);
  const changed = f.list(draft.changes.map((c) => t(`admin.ai.profiles.change.${c}`)));
  const status =
    draft.changes.length === 0
      ? t('admin.ai.profiles.unchanged')
      : canPublish
        ? t('admin.ai.profiles.changed', { changes: changed })
        : t('admin.ai.profiles.compareFirst', { changes: changed });
  return (
    <Page
      audit={false}
      title={<TitleCode>{draft.purpose}</TitleCode>}
      sub={t('admin.ai.profiles.draftSub', {
        version: d.version,
        published: draft.published.version,
      })}
      actions={<BackButton label={t('admin.ai.profiles.backToHistory')} onBack={onBack} />}
      margin={
        <>
          <PublishedFacts draft={draft} />
          <ClassFacts cls={draft.class} />
        </>
      }
      actionBar={
        <ActionBar
          secondary={
            <>
              <Button variant="ghost" icon="x" onClick={onDiscard}>
                {t('admin.ai.profiles.discard')}
              </Button>
              {canPublish && (
                <Button variant="secondary" icon="list-checks" onClick={onCompare}>
                  {compared ? t('admin.ai.profiles.compareAgain') : t('admin.ai.profiles.compare')}
                </Button>
              )}
            </>
          }
          status={status}
          primary={
            canPublish ? (
              <Button icon="circle-check" onClick={onPublish}>
                {t('admin.ai.profiles.publish.action', { version: d.version })}
              </Button>
            ) : (
              <Button
                icon="list-checks"
                disabled={draft.changes.length === 0 || replay?.status === 'running'}
                onClick={onCompare}
              >
                {t('admin.ai.profiles.compare', { version: draft.published.version })}
              </Button>
            )
          }
        />
      }
    >
      {notice}
      {replay && (
        <Banner
          tone={compared ? 'success' : 'info'}
          icon="list-checks"
          title={
            compared
              ? t('admin.ai.profiles.replay.doneTitle', { date: f.dateTime(replay.at) })
              : t('admin.ai.profiles.replay.runningTitle')
          }
          action={
            <Button size="sm" variant="secondary" onClick={onOpenComparison}>
              {t('admin.ai.profiles.replay.open')}
            </Button>
          }
        >
          {compared
            ? t('admin.ai.profiles.replay.doneBody', {
                draft: replay.draft.passed,
                published: replay.published.passed,
                total: replay.source.count,
                version: replay.published.version,
              })
            : t('admin.ai.profiles.replay.runningBody', {
                done: replay.done,
                total: replay.source.count,
              })}
        </Banner>
      )}
      <DraftCandidates
        candidates={d.candidates}
        catalog={catalog}
        cls={draft.class}
        onChange={onCandidates}
      />
      <DraftSettings
        kind={draft.kind}
        choose={d.choose}
        single={d.candidates.length === 1}
        instructions={d.instructions}
        instructionVersions={instructionVersions}
        limits={d.limits}
        onChoose={onChoose}
        onInstructions={onInstructions}
        onLimits={onLimits}
      />
      {overlay}
    </Page>
  );
}
