// The rail's first form: the loop's steps, the three that are the person's sealed.
import { useT } from '@buffcore/i18n/react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { useDisplayLevel } from '../../app/level-choice.tsx';
import { stepAsking } from '../../app/loop-stage.ts';
import { usePlaces } from '../../app/places.ts';
import { openPrototype } from '../../app/prototype.ts';
import { codingPrerequisite } from '../../app/work.ts';
import {
  type Level,
  LOOP_STAGES,
  type LoopStage,
  SEALED_STAGES,
  type StudioPage,
} from '../types.ts';
import { LiveUnavailable } from './LiveUnavailable.tsx';
import { eyebrow, Pip, Row } from './railParts.tsx';

type LoopStepsProps = {
  level?: Level;
  stage: LoopStage;
  working?: readonly string[];
  places?: readonly StudioPage[];
  page: StudioPage;
  collapsed: boolean;
  onGo: (page: StudioPage) => void;
};

export function LoopSteps({
  level,
  stage,
  working,
  places,
  page,
  collapsed,
  onGo,
}: LoopStepsProps) {
  const t = useT();
  const at = LOOP_STAGES.indexOf(stage);
  return (
    <>
      {!collapsed && <span style={eyebrow}>{t('studio.frame.rail.loop')}</span>}
      <ol
        style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--space-1)' }}
      >
        {LOOP_STAGES.map((id, n) => (
          <LoopRow
            key={id}
            level={level}
            id={id}
            n={n}
            at={at}
            stage={stage}
            working={working}
            places={places}
            page={page}
            collapsed={collapsed}
            onGo={onGo}
          />
        ))}
      </ol>
    </>
  );
}

function LoopRow(props: LoopStepsProps & { id: LoopStage; n: number; at: number }) {
  const { id, n, at, working, places, page, collapsed, onGo } = props;
  const t = useT();
  const effective = useDisplayLevel(props.level);
  const state = usePlaces()?.state;
  if (places && !places.includes(id) && id !== 'live') return null;
  const available = !places || places.includes(id);
  const done =
    n < at ||
    (id === 'prototype' &&
      !!state &&
      codingPrerequisite(state, openPrototype(state)).status === 'ready');
  const writing = working?.includes(id);
  // The agent's questions wait on the person: the step is theirs to answer, not the next to open.
  const asking = !writing && !!state && stepAsking(state, id);
  const label = t(`studio.frame.page.${id}`);
  const next =
    n === at && !done && !asking && available
      ? t('studio.frame.rail.next', { step: label })
      : undefined;
  const sealed = SEALED_STAGES.includes(id);
  const row = (describedBy?: string) => (
    <Row
      on={page === id}
      current="step"
      collapsed={collapsed}
      label={next ?? label}
      title={next}
      describedBy={describedBy}
      onClick={available ? () => onGo(id) : undefined}
    >
      <Pip n={n + 1} done={done && page !== id} now={page === id} />
      {!collapsed && (
        <>
          <span style={{ flex: 1, minWidth: 0, display: 'grid' }}>
            <span style={{ color: 'var(--text-strong)', fontWeight: 'var(--weight-medium)' }}>
              {label}
            </span>
            {(writing || asking) && (
              <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
                {t(writing ? 'studio.loop.planning.writing.rail' : 'studio.work.state.waiting')}
              </span>
            )}
          </span>
          {writing && (
            <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
              <Icon
                name="loader-circle"
                size="var(--icon-sm)"
                label={t('studio.loop.planning.writing.rail')}
              />
            </span>
          )}
          {sealed && (
            <Icon
              name="shield-check"
              size="var(--icon-sm)"
              label={t(
                done
                  ? 'studio.frame.seal.done'
                  : id === 'release'
                    ? 'studio.frame.seal.todo'
                    : effective === undefined
                      ? 'studio.frame.seal.unknown'
                      : effective === 'auto'
                        ? 'studio.level.autoDoor'
                        : 'studio.frame.seal.todo',
              )}
            />
          )}
        </>
      )}
    </Row>
  );
  return (
    <li>
      {id === 'live' && !available ? (
        <LiveUnavailable compact={collapsed}>{row}</LiveUnavailable>
      ) : (
        row()
      )}
    </li>
  );
}
