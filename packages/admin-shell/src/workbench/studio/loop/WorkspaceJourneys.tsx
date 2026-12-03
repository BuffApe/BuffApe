// The workspace's journeys, by who does them and in which app; the open one lists its steps to jump
// to. A journey the running app plays is played; a console journey is followed by hand.
import { formatNumber, isRtl } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';
import { usePrototypeNarrow } from '../frame/layout.ts';
import type { WorkspaceGroup, WorkspaceJourney } from './workspace-journeys.ts';

const caps: CSSProperties = {
  ...captionText,
  margin: 0,
  display: 'flex',
  gap: 'var(--space-2)',
  alignItems: 'center',
  textTransform: 'uppercase',
  letterSpacing: 'var(--tracking-caps)',
};
export const rowButton: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  inlineSize: '100%',
  minBlockSize: 'var(--control-sm)',
  padding: 'var(--space-1) var(--space-2)',
  border: 0,
  borderRadius: 'var(--radius-control)',
  background: 'transparent',
  color: 'var(--text-body)',
  fontFamily: 'var(--font-body)',
  fontSize: 'var(--font-size-label)',
  lineHeight: 'var(--line-height-label)',
  textAlign: 'start',
  cursor: 'pointer',
};
/** A row at full touch size on a phone-wide studio. */
export function useRowButton(): CSSProperties {
  return usePrototypeNarrow() ? { ...rowButton, minBlockSize: 'var(--control-md)' } : rowButton;
}

/** A step's name, or "Step n" where the plan names none. */
export function useStepName() {
  const t = useT();
  const { locale } = useLocale();
  return (journey: WorkspaceJourney, step: number) =>
    journey.steps[step] || t('studio.workspace.stepName', { n: formatNumber(locale, step + 1) });
}

function Steps({
  journey,
  step,
  onStep,
}: {
  journey: WorkspaceJourney;
  step: number;
  onStep?: (step: number) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const name = useStepName();
  const row = useRowButton();
  return (
    <ol
      aria-label={t('studio.workspace.steps', { journey: journey.name })}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: 'var(--space-1)',
        paddingInlineStart: 'var(--space-5)',
      }}
    >
      {journey.steps.map((_, n) => {
        const on = !!onStep && n === step;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps are positions, never reordered
          <li key={n}>
            <button
              type="button"
              aria-current={on ? 'step' : undefined}
              aria-label={t('studio.workspace.stepGo', {
                n: formatNumber(locale, n + 1),
                name: name(journey, n),
              })}
              disabled={!onStep}
              onClick={() => onStep?.(n)}
              style={{
                ...row,
                cursor: onStep ? 'pointer' : 'default',
                background: on ? 'var(--brand-tint)' : 'transparent',
                color: on ? 'var(--brand-ink)' : 'var(--text-body)',
                fontWeight: on ? 'var(--weight-bold)' : 'var(--weight-regular)',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  ...captionText,
                  inlineSize: 'var(--space-5)',
                  display: 'inline-flex',
                  justifyContent: 'center',
                  color: 'inherit',
                }}
              >
                {onStep && n < step ? (
                  <Icon name="check" size="var(--icon-sm)" />
                ) : (
                  formatNumber(locale, n + 1)
                )}
              </span>
              <span style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>{name(journey, n)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export interface JourneyListProps {
  groups: readonly WorkspaceGroup[];
  /** The open journey (its id and app) and the step it is on. */
  open?: WorkspaceJourney;
  step: number;
  onOpen: (journey: WorkspaceJourney) => void;
  /** Jump to a step of the open journey; none while it cannot move (the app is not ready). */
  onStep?: (step: number) => void;
}

export function JourneyList({ groups, open, step, onOpen, onStep }: JourneyListProps) {
  const t = useT();
  const { locale } = useLocale();
  // A closed journey's chevron points along the reading direction.
  const closed = isRtl(locale) ? 'chevron-left' : 'chevron-right';
  const row = useRowButton();
  if (groups.length === 0) return <p style={{ margin: 0 }}>{t('studio.workspace.none')}</p>;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-4)', alignContent: 'start' }}>
      {groups.map((group) => {
        const app = t(group.where === 'app' ? 'studio.workspace.app' : 'studio.workspace.console');
        const label = group.role
          ? t('studio.workspace.group', { role: group.role, app })
          : t('studio.workspace.other', { app });
        return (
          <section
            key={`${group.where}:${group.role ?? ''}`}
            aria-label={label}
            style={{ display: 'grid', gap: 'var(--space-1)' }}
          >
            <h3 style={caps}>
              <Icon name={group.where === 'app' ? 'smartphone' : 'monitor'} size="var(--icon-sm)" />
              {label}
            </h3>
            {group.journeys.map((journey) => {
              const opened = open?.id === journey.id && open.where === journey.where;
              return (
                <div key={journey.id} style={{ display: 'grid', gap: 'var(--space-1)' }}>
                  <button
                    type="button"
                    aria-expanded={opened}
                    // A journey the running app plays; a planned one it does not is only read.
                    data-journey-choice={journey.key}
                    data-journey-plan={journey.key ? undefined : journey.id}
                    onClick={() => onOpen(journey)}
                    style={{
                      ...row,
                      color: 'var(--text-strong)',
                      fontWeight: opened ? 'var(--weight-bold)' : 'var(--weight-medium)',
                    }}
                  >
                    <Icon name={opened ? 'chevron-down' : closed} size="var(--icon-sm)" />
                    <span translate="no" style={{ flex: 1, minInlineSize: 0 }}>
                      {journey.name}
                    </span>
                    <span aria-hidden="true" style={captionText}>
                      {formatNumber(locale, journey.steps.length)}
                    </span>
                  </button>
                  {opened && (
                    <>
                      <Steps journey={journey} step={step} onStep={onStep} />
                      {journey.where === 'app' && !journey.key && (
                        <p style={{ ...captionText, margin: 0 }}>
                          {t('studio.workspace.notPlayable')}
                        </p>
                      )}
                      {journey.where === 'console' && (
                        <p style={{ ...captionText, margin: 0 }}>{t('studio.workspace.byHand')}</p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
