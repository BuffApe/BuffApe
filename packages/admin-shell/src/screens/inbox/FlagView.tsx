// One flag (an audited read): its facts, the product's panel with the moment in context, and the
// decision. A view: props in, UI out; the product's panel comes in as `panel`.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { KV } from '../../components/KV.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { BackButton } from './BackButton.tsx';
import { type DecisionDraft, FlagDecisionPanel } from './FlagDecision.tsx';
import { caption, EndedBadge, SeverityBadge, useAboutText } from './queue-parts.tsx';
import type { FlagDetail } from './queue-types.ts';

export interface FlagViewProps {
  flag: FlagDetail;
  /** The product's panel for this flag type (`createAdmin({ inboxKinds: { flag: { Panel } } })`). */
  panel?: ReactNode;
  draft: DecisionDraft;
  onDraft: (draft: DecisionDraft) => void;
  onDecide: () => void;
  onBack: () => void;
  /** More header actions (assigning it). */
  actions?: ReactNode;
  /** What the last write said, and the question being asked. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

export function FlagView({
  flag,
  panel,
  draft,
  onDraft,
  onDecide,
  onBack,
  actions,
  notice,
  overlay,
}: FlagViewProps) {
  const t = useT();
  const f = useFormat();
  const about = useAboutText();
  return (
    <Page
      audit
      title={flag.subject}
      actions={
        <>
          <BackButton onBack={onBack} />
          {actions}
        </>
      }
    >
      {notice}
      {flag.paged && !flag.decision && (
        <Banner tone="info" icon="bell">
          {t('admin.inbox.flag.paged', {
            names: f.list(flag.paged.to),
            date: f.dateTime(flag.paged.at),
          })}
        </Banner>
      )}
      <Panel>
        <KV
          cols={2}
          items={[
            [
              t('admin.inbox.field.displayId'),
              <span key="id" style={monoText}>
                {flag.displayId}
              </span>,
            ],
            [t('admin.inbox.cols.severity'), <SeverityBadge key="sev" severity={flag.severity} />],
            [t('admin.inbox.field.type'), flag.type],
            [t('admin.inbox.field.status'), <EndedBadge key="st" ended={flag.decision} />],
            [t('admin.inbox.cols.about'), about(flag.about)],
            [t('admin.inbox.cols.assignee'), flag.assignee ?? t('admin.inbox.assignee.nobody')],
            [t('admin.inbox.cols.raised'), f.dateTime(flag.raisedAt)],
          ]}
        />
      </Panel>
      {panel ?? (
        <Panel title={t('admin.inbox.flag.context')}>
          <span style={caption}>{t('admin.inbox.flag.noContext')}</span>
        </Panel>
      )}
      <FlagDecisionPanel flag={flag} draft={draft} onDraft={onDraft} onDecide={onDecide} />
      {overlay}
    </Page>
  );
}
