import { useT } from '@buffcore/i18n/react';
import { Panel } from '../../../components/Panel.tsx';
import { ReasonButton } from './ReasonButton.tsx';
import type { StructurePageProps } from './StructurePage.tsx';

export function StructurePrompts(props: StructurePageProps) {
  return (
    <>
      <StructureQuestions />
      <StructureJourneys {...props} />
    </>
  );
}

function StructureQuestions() {
  const t = useT();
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
        {['sections', 'main', 'people', 'screens'].map((key) => (
          <li key={key}>{t(`studio.structure.q.${key}`)}</li>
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
