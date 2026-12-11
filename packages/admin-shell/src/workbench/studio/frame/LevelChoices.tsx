// The level sheet as one choice: four plain rows, the selected one open to a few short lines, Never
// ask as its own row while Autopilot is selected, one sentence for what never changes, and one save
// line with its Details folded (LevelSave).
import { useT } from '@buffcore/i18n/react';
import { useRef } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import type { LevelChoice } from '../../app/level-choice.tsx';
import type { Level } from '../types.ts';
import { LevelSave } from './LevelSave.tsx';
import { NeverAskSetting } from './NeverAskSetting.tsx';

const stack = { display: 'grid', gap: 'var(--space-3)', minInlineSize: 0 } as const;
const buttonStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  minInlineSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;

/** The sheet's rows, as drawn: the most the agent does first. Each opens to this many lines. */
const ROWS = [
  ['auto', 3],
  ['review', 2],
  ['guide', 2],
  ['lead', 2],
] as const satisfies readonly (readonly [Level, number])[];

type Props = {
  store: LevelChoice;
  onLevel?: (level: Level) => void;
  /** The default agent's name; "Your agent" when it is not known. */
  agent?: string;
};

export function LevelChoices({ store, onLevel, agent }: Props) {
  const t = useT();
  const choices = useRef<HTMLFieldSetElement>(null);
  const name = agent || t('studio.level.yourAgent');
  return (
    <div style={{ ...bodyText, ...stack, gap: 'var(--space-4)', overflowWrap: 'anywhere' }}>
      {!onLevel && (
        <p id="studio-level-right" style={{ margin: 0, color: 'var(--text-muted)' }}>
          {store.where !== undefined
            ? t('studio.level.elsewhere', { where: store.where })
            : t('studio.level.needsSettings')}
        </p>
      )}
      <fieldset
        ref={choices}
        aria-label={t('studio.level.choices')}
        style={{ ...stack, gap: 'var(--space-2)', border: 0, padding: 0, margin: 0 }}
      >
        {ROWS.map(([level, more]) => (
          <LevelRow
            key={level}
            level={level}
            more={more}
            agent={name}
            store={store}
            onLevel={onLevel}
          />
        ))}
      </fieldset>
      {(store.proposed ?? store.effective) === 'auto' && (
        <NeverAskSetting
          on={!!store.neverAsk}
          onChange={store.onNeverAsk}
          busy={store.status === 'pending'}
          agent={name}
        />
      )}
      <p style={{ margin: 0, display: 'flex', gap: 'var(--space-2)', color: 'var(--text-muted)' }}>
        <span style={{ display: 'inline-flex', paddingBlockStart: 'var(--space-1)' }}>
          <Icon name="shield-check" size="var(--icon-sm)" />
        </span>
        <span>{t('studio.level.always')}</span>
      </p>
      <LevelSave store={store} onLevel={onLevel} choices={choices} />
    </div>
  );
}

/** While a save is in flight the rows look off but stay focusable, so focus stays in the sheet. */
const busyLook = {
  background: 'var(--surface-sunken)',
  color: 'var(--text-disabled)',
  border: 'var(--border-width-control) solid var(--border-control)',
  cursor: 'default',
} as const;

const chosenLook = {
  background: 'var(--brand-tint)',
  border: 'var(--border-width-selected) solid var(--brand-solid)',
} as const;

function LevelRow({
  level,
  more,
  agent,
  store,
  onLevel,
}: Omit<Props, 'agent'> & { level: Level; more: number; agent: string }) {
  const t = useT();
  const busy = store.status === 'pending';
  const checked = store.proposed === level;
  const name = t(`studio.level.level.${level}`);
  const described = [
    `studio-level-line-${level}`,
    checked && `studio-level-more-${level}`,
    busy && 'studio-level-save',
    !onLevel && 'studio-level-right',
  ].filter(Boolean);
  return (
    <Button
      size="lg"
      variant="secondary"
      aria-label={name}
      aria-pressed={checked}
      aria-describedby={described.join(' ')}
      disabled={!onLevel}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onLevel?.(level)}
      style={{
        ...buttonStyle,
        width: '100%',
        justifyContent: 'flex-start',
        alignItems: 'flex-start',
        textAlign: 'start',
        gap: 'var(--space-3)',
        paddingInline: 'var(--space-4)',
        fontWeight: 'var(--weight-regular)',
        ...(busy ? busyLook : checked && onLevel ? chosenLook : {}),
      }}
    >
      <Dot on={checked} />
      <span style={{ display: 'grid', gap: 'var(--space-1)', minInlineSize: 0 }}>
        <span>
          <strong>{name}</strong>
          {' · '}
          <span id={`studio-level-line-${level}`}>
            {t(`studio.level.line.${level}`, { agent })}
          </span>
        </span>
        {checked && (
          <span
            id={`studio-level-more-${level}`}
            style={{
              ...captionText,
              fontWeight: 'var(--weight-regular)',
              color: 'inherit',
              display: 'grid',
              gap: 'var(--space-1)',
              paddingInlineStart: 'var(--space-4)',
            }}
          >
            {Array.from({ length: more }, (_, i) => `studio.level.more.${level}.${i + 1}`).map(
              (line) => (
                <span key={line} style={{ display: 'list-item', listStyleType: 'disc' }}>
                  {t(line)}
                </span>
              ),
            )}
          </span>
        )}
      </span>
    </Button>
  );
}

/** A radio's look for a pressed button: the row is a button, so a click saves at once. */
function Dot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        boxSizing: 'border-box',
        inlineSize: 'var(--icon-sm)',
        blockSize: 'var(--icon-sm)',
        marginBlockStart: 'var(--space-1)',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--surface-page)',
        border: on
          ? 'calc(var(--icon-sm) / 4) solid var(--brand-solid)'
          : 'var(--border-width-control) solid var(--border-control)',
      }}
    />
  );
}
