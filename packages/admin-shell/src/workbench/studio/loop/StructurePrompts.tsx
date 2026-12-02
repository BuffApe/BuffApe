import { useLocale, useT } from '@buffcore/i18n/react';
import { Panel } from '../../../components/Panel.tsx';
import { captionText } from '../../../components/styles.ts';
import { ReasonButton } from './ReasonButton.tsx';
import type { StructurePageProps } from './StructurePage.tsx';
import { structureAnswers } from './structure-answers.ts';

export function StructurePrompts(props: StructurePageProps) {
  return (
    <>
      <StructureQuestions structure={props.structure} />
      <StructureJourneys {...props} />
    </>
  );
}

/** Each question with its answer from `plan/structure.md`, or a pointer to the chat. */
function StructureQuestions({ structure }: Pick<StructurePageProps, 'structure'>) {
  const t = useT();
  const { locale } = useLocale();
  const answers = structureAnswers(structure, t, locale);
  return (
    <Panel title={t('studio.structure.questions')}>
      <ul
        style={{
          margin: 0,
          paddingInlineStart: 'var(--space-5)',
          display: 'grid',
          gap: 'var(--space-3)',
        }}
      >
        {(['sections', 'main', 'people', 'screens'] as const).map((key) => (
          <li key={key} style={{ display: 'grid', gap: 'var(--space-1)', minInlineSize: 0 }}>
            <strong style={{ color: 'var(--text-strong)' }}>
              {t(`studio.structure.q.${key}`)}
            </strong>
            {answers[key].length ? (
              answers[key].map((answer) => (
                <span key={answer} style={{ overflowWrap: 'anywhere' }}>
                  {answer}
                </span>
              ))
            ) : (
              <span style={captionText}>{t('studio.structure.a.none')}</span>
            )}
          </li>
        ))}
      </ul>
      <p style={{ margin: 0 }}>{t('studio.structure.askAgain')}</p>
    </Panel>
  );
}

function StructureJourneys({
  agent,
  journeys,
  draft,
  onStart,
  structure,
  problem,
}: StructurePageProps) {
  const t = useT();
  return (
    <Panel title={t('studio.structure.fromJourneys')}>
      <p style={{ margin: 0 }}>
        {t(
          journeys.some((group) => group.names.length)
            ? 'studio.structure.fromHelp'
            : 'studio.structure.noJourneys',
        )}
      </p>
      {journeys.map((group) => (
        <div key={group.role}>
          <strong>{group.role}</strong>
          <ul style={{ marginBlockEnd: 0, paddingInlineStart: 'var(--space-5)' }}>
            {group.names.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      ))}
      <ReasonButton
        size="sm"
        disabled={!onStart}
        why={draft?.writing ? t('studio.loop.planning.why.writing', { agent }) : undefined}
        onClick={() =>
          onStart?.(t(structure || problem ? 'studio.structure.correct' : 'studio.structure.start'))
        }
      >
        {t(structure || problem ? 'studio.structure.correct' : 'studio.structure.start')}
      </ReasonButton>
    </Panel>
  );
}
