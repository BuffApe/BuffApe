import { limitedLevel } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { type RefObject, useRef } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import { type Level, LEVELS as levels } from '../types.ts';
import { NeverAskSetting } from './NeverAskSetting.tsx';

export const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
export const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;
const columns = {
  ...stack,
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, calc(var(--space-6) * 18)), 1fr))',
} as const;

/** The approved level drawing, supplied with the served save facts. */
type Props = {
  store: LevelChoice;
  onLevel?: (level: Level) => void;
};
export function LevelChoices(props: Props) {
  const t = useT();
  const choices = useRef<HTMLFieldSetElement>(null);
  return (
    <div style={{ ...bodyText, ...stack, overflowWrap: 'anywhere' }}>
      <p style={{ margin: 0 }}>{t('studio.level.intro')}</p>
      <Panel title={t('studio.level.choices')}>
        <SaveStatus {...props} choices={choices} />
        {!props.onLevel && (
          <p id="studio-level-right" style={{ margin: 0 }}>
            {props.store.where !== undefined
              ? t('studio.level.elsewhere', { where: props.store.where })
              : t('studio.level.needsSettings')}
          </p>
        )}
        <ChoiceButtons {...props} choices={choices} />
      </Panel>
      <DesignPromises store={props.store} />
      <PersonOnly />
    </div>
  );
}

type Inner = Props & { choices: RefObject<HTMLFieldSetElement | null> };

function SaveStatus({ store, onLevel, choices }: Inner) {
  const t = useT();
  const { proposed, committed, effective: current } = store;
  const changed = current && committed && proposed && proposed !== committed;
  return (
    <>
      <div style={{ ...stack, display: 'flex', flexWrap: 'wrap' }}>
        {(['proposed', 'committed', 'effective'] as const).map((kind) => (
          <div key={kind} data-level={kind} style={{ ...stack, gap: 'var(--space-1)', flex: 1 }}>
            <span style={captionText}>{t(`studio.level.${kind}`)}</span>
            <strong>
              {(kind === 'effective' ? current : store[kind])
                ? t(`studio.level.level.${kind === 'effective' ? current : store[kind]}`)
                : t('studio.level.unknown')}
            </strong>
          </div>
        ))}
      </div>
      {store.commit && (
        <p style={{ ...captionText, margin: 0 }}>
          {t('studio.level.commit')} <code>{store.commit}</code>
        </p>
      )}
      <p
        role={store.status === 'refused' || store.status === 'partial' ? 'alert' : 'status'}
        style={{ margin: 0 }}
      >
        {t(`studio.level.status.${store.status}`)}
      </p>
      {store.detail && (
        <p data-reason style={{ margin: 0, whiteSpace: 'pre-line' }}>
          {store.detail}
        </p>
      )}
      <p style={{ margin: 0 }}>{t('studio.level.scope')}</p>
      {changed && (
        <p data-timing style={{ margin: 0, fontWeight: 'var(--weight-heading)' }}>
          {
            // The server lands a choice at or below the saved level at once (it only lowers
            // authority); one above waits for a commit. The saved level is in effect only while
            // nothing lowers it.
            limitedLevel(committed, proposed) === proposed ? (
              t('studio.level.downgrade')
            ) : (
              <>
                <span>{t('studio.level.upgrade')}</span>
                {current === committed && <span> {t('studio.level.upgradeStays')}</span>}
              </>
            )
          }
        </p>
      )}
      {store.status === 'refused' && proposed && (
        <Button
          size="lg"
          style={buttonStyle}
          disabled={!onLevel}
          onClick={() => {
            onLevel?.(proposed);
            // This button leaves while its save runs: focus moves to the chosen level, which
            // stays, so it stays in the sheet and Escape still closes it.
            choices.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
          }}
        >
          {t('studio.level.retry')}
        </Button>
      )}
      {store.status === 'pending' && (
        <p id="studio-level-hold" style={{ margin: 0 }}>
          {t('studio.level.hold')}
        </p>
      )}
    </>
  );
}

/** While a save is in flight the buttons look off but stay focusable, so focus stays in the sheet. */
const busyLook = {
  background: 'var(--surface-sunken)',
  color: 'var(--text-disabled)',
  border: 'var(--border-width-control) solid var(--border-control)',
  cursor: 'default',
} as const;

/** The chosen Autopilot card, holding its choice and the Never ask switch on one tint. */
const chosenCard = {
  display: 'grid',
  alignContent: 'start',
  minInlineSize: 0,
  background: 'var(--brand-tint)',
  borderRadius: 'var(--radius-control)',
} as const;

const plainCard = { display: 'grid', minInlineSize: 0 } as const;

function ChoiceButtons({ store, onLevel, choices }: Inner) {
  const t = useT();
  const busy = store.status === 'pending';
  return (
    <fieldset
      ref={choices}
      aria-label={t('studio.level.choices')}
      style={{ ...columns, border: 0, padding: 0, margin: 0 }}
    >
      {levels.map((level) => {
        const choice = (
          <Button
            size="lg"
            variant={store.proposed === level ? 'tonal' : 'secondary'}
            aria-label={t(`studio.level.level.${level}`)}
            aria-pressed={store.proposed === level}
            aria-describedby={`studio-level-description-${level}${store.status === 'pending' ? ' studio-level-hold' : ''}${!onLevel ? ' studio-level-right' : ''}`}
            disabled={!onLevel}
            aria-disabled={busy || undefined}
            onClick={() => !busy && onLevel?.(level)}
            style={{
              ...buttonStyle,
              ...(busy ? busyLook : {}),
              ...stack,
              textAlign: 'start',
              alignContent: 'start',
              justifyContent: 'stretch',
            }}
          >
            <strong>{t(`studio.level.level.${level}`)}</strong>
            <span
              id={`studio-level-description-${level}`}
              style={{ fontWeight: 'var(--weight-regular)' }}
            >
              {t(`studio.level.description.${level}`)}
            </span>
          </Button>
        );
        // "Never ask" sits inside the Autopilot card, only while Autopilot is the chosen level. Each
        // choice keeps its wrapper, so a click that chooses Autopilot keeps the button and its focus.
        const never = level === 'auto' && (store.proposed ?? store.effective) === 'auto';
        return (
          <div key={level} data-level-card={level} style={never ? chosenCard : plainCard}>
            {choice}
            {never && (
              <div style={{ paddingInline: 'var(--space-4)', paddingBlockEnd: 'var(--space-3)' }}>
                <NeverAskSetting on={!!store.neverAsk} onChange={store.onNeverAsk} />
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

function DesignPromises({ store }: Pick<Props, 'store'>) {
  const t = useT();
  const current = store.effective;
  return (
    <section aria-label={t('studio.level.design')} style={stack}>
      <h2 style={{ margin: 0, fontSize: 'var(--font-size-body)' }}>{t('studio.level.design')}</h2>
      <div style={columns}>
        {(['brand', 'prototype'] as const).map((step) => (
          <Panel key={step} title={t(`studio.level.${step}`)}>
            <strong data-design-seal={step}>
              {t(
                current === undefined
                  ? 'studio.level.sealUnknown'
                  : current === 'auto'
                    ? 'studio.level.agentSeal'
                    : 'studio.level.personSeal',
              )}
            </strong>
            <p style={{ margin: 0 }}>{t(`studio.level.design.${current ?? 'unknown'}`)}</p>
            <p style={{ ...captionText, margin: 0 }}>{t('studio.level.named')}</p>
          </Panel>
        ))}
      </div>
    </section>
  );
}

function PersonOnly() {
  const t = useT();
  return (
    <Panel title={t('studio.level.personOnly')}>
      <ul style={{ ...stack, listStyle: 'none', margin: 0, padding: 0 }}>
        {(['release', 'money', 'people'] as const).map((door) => (
          <li key={door} data-person-door={door} style={{ ...stack, gap: 'var(--space-1)' }}>
            <strong>{t(`studio.level.${door}`)}</strong>
            <span>{t('studio.level.only')}</span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0 }}>{t('studio.level.boundary')}</p>
    </Panel>
  );
}
