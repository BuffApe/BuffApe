// The step itself, last: read it, then go on or change something. When the step's files wait to be
// saved by hand, Save is the card's primary, with its files; Next stays below, saying why it waits.
import type { ReviewStep } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Button } from '../../../../components/Button.tsx';
import { ReasonButton } from '../ReasonButton.tsx';
import { ReviewedSaveView } from '../ReviewedSave.tsx';
import { nextReason, SaveStep, type StepDraft } from '../SaveStep.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import { CardActions, cardHeading, cardLead, cardStack, tall } from './TurnCard.tsx';

/** Each step's own Next, as its header said it before the card. */
export const NEXT_LABEL: Record<ReviewStep, string> = {
  brief: 'studio.loop.brief.next',
  plan: 'studio.loop.plan.next',
  journeys: 'studio.loop.journeys.next',
  structure: 'studio.structure.next',
};

/** Saving by hand is the next thing: its files wait for review, or for Save. */
export const saveNext = (draft: StepDraft | undefined) =>
  !!draft?.review || (!!draft?.save && draft.save.state !== 'saved');

export function StepTurn({
  step,
  agent,
  draft,
  why,
  sending,
  onNext,
  onReply,
}: {
  step: ReviewStep;
  agent: string;
  draft?: StepDraft;
  /** The card's last press is on its way: Change something says so at once. */
  sending?: boolean;
  /** Why Next waits, beyond the save (Structure's own problem). */
  why?: string;
  onNext?: (label: string) => void;
  onReply?: (text: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const label = t(NEXT_LABEL[step]);
  const next = (primary: boolean) => (
    <ReasonButton
      size="lg"
      iconEnd="chevron-right"
      variant={primary ? 'primary' : 'secondary'}
      style={tall}
      why={why ?? nextReason(draft, t)}
      disabled={!onNext}
      onClick={() => onNext?.(label)}
    >
      {label}
    </ReasonButton>
  );
  if (draft && saveNext(draft))
    return (
      <>
        <h2 style={cardHeading}>{t('studio.one.save.title')}</h2>
        {draft.review ? (
          <ReviewedSaveView save={draft.review} />
        ) : (
          draft.save && <SaveStep save={draft.save} agent={agent} onSave={draft.onSave} />
        )}
        <CardActions>{next(false)}</CardActions>
      </>
    );
  return (
    <>
      <div style={cardStack}>
        <h2 style={cardHeading}>{t(`studio.one.read.${step}`)}</h2>
        <p style={cardLead}>{t(`studio.one.read.${step}.lead`, { agent })}</p>
      </div>
      {open ? (
        <ReplyBox
          agent={agent}
          label={t('studio.one.reply.change')}
          send={t('studio.one.reply.sendChange')}
          onSend={
            onReply &&
            ((text) => {
              setOpen(false);
              onReply(text);
            })
          }
          onCancel={() => setOpen(false)}
        />
      ) : (
        <CardActions>
          {next(true)}
          {onReply && (
            <Button
              size="lg"
              variant="ghost"
              style={tall}
              disabled={sending}
              onClick={() => setOpen(true)}
            >
              {sending ? t('studio.one.sending') : t('studio.one.read.change')}
            </Button>
          )}
        </CardActions>
      )}
    </>
  );
}
