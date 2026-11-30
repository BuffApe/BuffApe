import { useT } from '@buffcore/i18n/react';
import { bodyText } from '../../../components/styles.ts';
import { agentName } from '../../app/agents.ts';
import type { QuestionChoice } from '../../app/question-choices.ts';
import { isChoiceQuestion, questionKey } from '../../app/questions.ts';
import { ReasonButton } from './ReasonButton.tsx';

export interface QuestionControls {
  choices?: Record<string, QuestionChoice>;
  onChoose?: (question: string, number: number) => void;
  busy?: boolean;
}

export function QuestionReply({
  question,
  number,
  onAnswer,
  controls,
}: {
  question: string;
  number: number;
  onAnswer?: (question: string, key?: string) => void;
  controls: QuestionControls;
}) {
  const t = useT();
  const key = questionKey(question, number);
  const choice = controls.choices?.[key];
  const status = choice?.status;
  const stack = { display: 'grid', gap: 'var(--space-4)', minInlineSize: 0 } as const;
  if (status === 'pending') return <p role="status">{t('studio.questions.pending')}</p>;
  return (
    <div style={stack}>
      {status === 'failed' && <p role="alert">{t('studio.questions.failed')}</p>}
      {status === 'delegated' && (
        <div
          role="status"
          style={{
            ...stack,
            ...bodyText,
            overflowWrap: 'anywhere',
          }}
        >
          <strong>{t('studio.questions.result')}</strong>
          {choice?.agent && (
            <span>{t('studio.questions.by', { agent: agentName(choice.agent) })}</span>
          )}
          <span style={{ whiteSpace: 'pre-wrap' }}>{choice?.answer}</span>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <ReasonButton
          size="lg"
          variant="secondary"
          disabled={!onAnswer}
          onClick={() => onAnswer?.(question, key)}
        >
          {t(status === 'delegated' ? 'studio.questions.change' : 'studio.loop.planning.answer')}
        </ReasonButton>
        {isChoiceQuestion(question) && status !== 'delegated' && (
          <ReasonButton
            size="lg"
            variant="secondary"
            disabled={!controls.onChoose || controls.busy}
            onClick={() => controls.onChoose?.(question, number)}
          >
            {t(status === 'failed' ? 'studio.questions.retry' : 'studio.loop.choice.forMe')}
          </ReasonButton>
        )}
      </div>
    </div>
  );
}
