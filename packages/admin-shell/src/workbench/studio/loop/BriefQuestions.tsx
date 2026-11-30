import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../../components/Banner.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText, panelSurface } from '../../../components/styles.ts';
import { questionKey, questionLines } from '../../app/questions.ts';
import type { Level } from '../types.ts';
import type { BriefSample } from './BriefPage.tsx';
import { PlanningChoice as ChoiceCard } from './PlanningChoice.tsx';
import { type QuestionControls, QuestionReply } from './QuestionReply.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { BriefQuestion, ChoiceDef } from './types.ts';

const list = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'grid',
  gap: 'var(--space-2)',
} as const;

/** The agent's open questions, and what the person's setting means for them. */
export function BriefSide({
  sample,
  level,
  onAction,
  onAnswer,
  questionControls,
}: {
  sample: BriefSample;
  /** Absent when the level is not confirmed: no level is named then. */
  level?: Level;
  onAction?: (action: string) => void;
  onAnswer?: (question: string, key?: string) => void;
  questionControls?: QuestionControls;
}) {
  const t = useT();
  const { brief, choices } = sample;
  const questions = listedQuestions(brief, questionControls);
  const agent = sample.product.agent.name;
  return (
    <>
      <Panel title={t('studio.loop.brief.questions', { agent })}>
        {questions.length === 0 && (
          <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
            <strong>{t('studio.questions.empty')}</strong>
            <p style={{ ...bodyText, margin: 0 }}>{t('studio.questions.emptyHelp')}</p>
          </div>
        )}
        <ol style={{ ...list, gap: 'var(--space-3)' }}>
          {questions.map(({ q, number }) => (
            <Question
              key={questionKey(q.question, number)}
              q={q}
              number={number}
              choice={q.choice ? choices?.[q.choice] : undefined}
              agent={agent}
              level={level}
              onAction={onAction}
              onAnswer={onAnswer}
              questionControls={questionControls}
            />
          ))}
        </ol>
      </Panel>
      {questionControls && questions.length > 0 && (
        <Banner tone="info">{t('studio.questions.boundary')}</Banner>
      )}
      <Banner tone="info">
        {t(
          level === 'auto'
            ? 'studio.loop.brief.onAuto'
            : level === 'guide' &&
                brief.questions.some((q) => q.choice && choices?.[q.choice]?.options.length)
              ? 'studio.loop.brief.onGuide'
              : 'studio.loop.brief.answer',
        )}
      </Banner>
    </>
  );
}

interface QuestionProps {
  q: BriefQuestion;
  number: number;
  onAction?: (action: string) => void;
  /** A host may focus the composer with this question; it must not send it. */
  onAnswer?: (question: string, key?: string) => void;
  questionControls?: QuestionControls;
  choice?: ChoiceDef;
  agent: string;
  level?: Level;
}

function Question({
  q,
  number,
  choice: suppliedChoice,
  onAction,
  onAnswer,
  agent,
  level,
  questionControls,
}: QuestionProps) {
  const t = useT();
  const choice = suppliedChoice?.options.length ? suppliedChoice : undefined;
  return (
    <li
      style={{
        display: 'grid',
        gap: 'var(--space-1)',
        ...(questionControls && !choice
          ? {
              ...panelSurface,
              minInlineSize: 0,
              padding: 'var(--space-5)',
              gap: 'var(--space-4)',
            }
          : {}),
      }}
    >
      {choice ? (
        <ChoiceCard
          onAction={onAction}
          def={choice}
          agent={agent}
          made={level === 'auto' ? { id: choice.pick, by: 'agent' } : undefined}
        />
      ) : (
        <>
          {questionControls ? (
            <h3
              style={{
                ...bodyText,
                margin: 0,
                overflowWrap: 'anywhere',
                fontWeight: 'var(--weight-semibold)',
              }}
            >
              {q.question}
            </h3>
          ) : (
            <span style={bodyText}>{q.question}</span>
          )}
          {(!questionControls || q.answer) && (
            <span
              style={{
                ...captionText,
                display: 'flex',
                gap: 'var(--space-1)',
                alignItems: 'center',
              }}
            >
              {q.answer && <Icon name="check" size="var(--icon-sm)" />}
              {q.answer}
            </span>
          )}
        </>
      )}
      {!choice &&
        !q.answer &&
        (questionControls ? (
          <QuestionReply
            question={q.question}
            number={number}
            onAnswer={onAnswer}
            controls={questionControls}
          />
        ) : onAnswer ? (
          <span>
            <ReasonButton
              size="sm"
              variant="ghost"
              icon="message-square"
              onClick={() => onAnswer(q.question)}
            >
              {t('studio.loop.planning.answer')}
            </ReasonButton>
          </span>
        ) : (
          <span style={captionText}>{t('studio.loop.planning.answerHint')}</span>
        ))}
    </li>
  );
}

/** Saved prose may disappear during a turn; that chat's numbered questions still have a state. */
function listedQuestions(
  brief: BriefSample['brief'],
  controls?: QuestionControls,
): { q: BriefQuestion; number: number }[] {
  const states = Object.values(controls?.choices ?? {}).sort((a, b) => a.number - b.number);
  const surviving = brief.questions
    .filter((q) => questionLines(q.question).length)
    .map((q, index) => ({
      q,
      identity: states.find(
        (choice) => choice.question === q.question && choice.number === index + 1,
      ),
    }));
  const remaining = states.filter((choice) => !surviving.some((item) => item.identity === choice));
  for (const item of surviving) {
    if (item.identity) continue;
    const match = remaining.findIndex((choice) => choice.question === item.q.question);
    if (match >= 0) item.identity = remaining.splice(match, 1)[0];
  }
  const used = new Set(states.map((choice) => choice.number));
  let next = 1;
  const questions = surviving.map(({ q, identity }) => {
    if (identity) return { q, number: identity.number };
    while (used.has(next)) next++;
    used.add(next);
    return { q, number: next++ };
  });
  return [
    ...questions,
    ...remaining.map((choice) => ({ q: { question: choice.question }, number: choice.number })),
  ];
}
