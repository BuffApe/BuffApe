import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Page } from '../../../components/Page.tsx';
import { Place } from '../frame/Place.tsx';
import type { Level } from '../types.ts';
import { BriefDocument } from './BriefDocument.tsx';
import { BriefSide } from './BriefQuestions.tsx';
import { NotThisCard } from './NotThisCard.tsx';
import { Path, TwoColumns } from './parts.tsx';
import type { QuestionControls } from './QuestionReply.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import { nextReason, type StepDraft, StepNotes } from './SaveStep.tsx';
import type { BriefDoc, LoopSample } from './types.ts';

export interface BriefSample {
  product: { name: string; agent: { name: string } };
  brief: BriefDoc;
  notThis?: readonly string[];
  choices?: Partial<LoopSample['choices']>;
}

interface BriefPageProps {
  sample: BriefSample;
  level?: Level;
  saved?: boolean;
  onNext?: (label: string) => void;
  onAction?: (action: string) => void;
  onAnswer?: (question: string, key?: string) => void;
  questionControls?: QuestionControls;
  /** (BC-D41): the step's save, why its next waits, its turn still writing. */
  draft?: StepDraft;
  /** "Not this project": the lines in plan/not-this.md; unset draws no card. */
  notThis?: readonly string[];
  notThisTyping?: string;
  onAddNot?: (line: string) => void;
}

export function BriefPage({
  sample,
  level,
  saved = true,
  onNext,
  onAction,
  onAnswer,
  questionControls,
  draft,
  notThis,
  notThisTyping,
  onAddNot,
}: BriefPageProps) {
  const t = useT();
  const label = t('studio.loop.brief.next');
  const { brief } = sample;
  const agent = sample.product.agent.name;
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 1 }), t('studio.frame.page.brief')]}
      title={t('studio.loop.brief.title', { name: sample.product.name })}
      sub={saved ? t('studio.loop.brief.lead', { agent }) : undefined}
      actions={
        <>
          <Path>plan/brief.md</Path>
          {saved && !draft?.save && (
            <Badge tone="success" icon="check">
              {t('studio.loop.brief.saved')}
            </Badge>
          )}
          <ReasonButton
            size="sm"
            why={nextReason(draft, t)}
            disabled={!onNext}
            onClick={() => onNext?.(label)}
          >
            {label}
          </ReasonButton>
        </>
      }
    >
      <Place id="tabs:brief" />
      {draft && <StepNotes draft={draft} agent={agent} />}
      <TwoColumns
        main={<BriefDocument brief={brief} />}
        side={
          <>
            <BriefSide
              sample={sample}
              level={level}
              onAction={onAction}
              onAnswer={onAnswer}
              questionControls={questionControls}
            />
            {notThis && <NotThisCard lines={notThis} typing={notThisTyping} onAdd={onAddNot} />}
            <Place id="side:brief" />
          </>
        }
      />
    </Page>
  );
}
