import { useT } from '@buffcore/i18n/react';
import { type ReactNode, useId, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { visuallyHidden } from '../../../components/field.tsx';
import { Select } from '../../../components/Select.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { TextField } from '../../../components/TextField.tsx';
import { segLook, segTrack } from '../frame/Segmented.tsx';
import type { BoardLanes, WorkMode, WorkPlan, WorkUi } from './types.ts';

const modes: readonly WorkMode[] = ['list', 'milestone', 'journey', 'board'];
const laneChoices: readonly BoardLanes[] = ['none', 'milestone', 'journey'];
const target = {
  minBlockSize: 'max(var(--control-md), var(--target))',
  minInlineSize: 'var(--target)',
};

const radioFocus = `
  [data-work-mode] input:focus-visible + span {
    outline: var(--focus-ring-width) solid var(--focus-ring);
    outline-offset: var(--focus-ring-gap);
  }
`;

/** One choice of a few, drawn as quiet chips: the Work view, and a phone's board column. */
export function RadioChips<T extends string>({
  label,
  value,
  options,
  onChange,
  columns,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  /** Equal columns (a phone); none: one wrapping row. */
  columns?: number;
}) {
  const name = useId();
  return (
    <div
      style={{
        ...segTrack,
        display: columns ? 'block' : 'inline-flex',
        justifySelf: columns ? undefined : 'start',
      }}
    >
      <div
        data-work-mode
        role="radiogroup"
        aria-label={label}
        style={{
          minInlineSize: 0,
          display: columns ? 'grid' : 'flex',
          gridTemplateColumns: columns ? `repeat(${columns}, minmax(0, 1fr))` : undefined,
          flexWrap: 'wrap',
          gap: segTrack.gap,
        }}
      >
        <style>{radioFocus}</style>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <label
              key={option.value}
              style={{ position: 'relative', display: 'grid', minInlineSize: 0 }}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={active}
                onChange={() => onChange(option.value)}
                style={{
                  position: 'absolute',
                  inset: 0,
                  inlineSize: '100%',
                  blockSize: '100%',
                  margin: 0,
                  opacity: 0,
                  cursor: 'pointer',
                }}
              />
              <span
                style={{
                  ...segLook(active),
                  ...(columns ? target : {}),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'var(--space-1)',
                  textAlign: 'center',
                  // A phone's four columns: whole words, wrapped between them.
                  ...(columns ? { paddingInline: 'var(--space-1)' } : { overflowWrap: 'anywhere' }),
                }}
              >
                {option.label}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function ViewSwitch({
  mode,
  onMode,
  narrow,
}: {
  mode: WorkMode;
  onMode: (mode: WorkMode) => void;
  narrow: boolean;
}) {
  const t = useT();
  return (
    <RadioChips
      label={t('studio.work.view')}
      value={mode}
      options={modes.map((value) => ({ value, label: t(`studio.work.view.${value}`) }))}
      onChange={onMode}
      columns={narrow ? modes.length : undefined}
    />
  );
}

export function WorkToolbar({
  plan,
  ui,
  onUi,
  narrow,
  searchId,
}: {
  plan: WorkPlan;
  ui: WorkUi;
  onUi: (ui: WorkUi) => void;
  narrow: boolean;
  searchId: string;
}) {
  const t = useT();
  const [sheet, setSheet] = useState(false);
  const count =
    Number(ui.filters.milestone !== undefined) + Number(ui.filters.journey !== undefined);
  const selectors = (['milestone', 'journey'] as const).map((kind) => {
    const value = ui.filters[kind];
    return (
      <Select
        key={kind}
        label={t(`studio.work.filter.${kind}`)}
        labelHidden={!narrow}
        value={value === undefined ? '' : `:${value}`}
        onChange={(value) =>
          onUi({ ...ui, filters: { ...ui.filters, [kind]: value ? value.slice(1) : undefined } })
        }
        options={[
          { value: '', label: t(`studio.work.filter.${kind}.all`) },
          ...(kind === 'milestone' ? plan.milestones : plan.journeys).map((name) => ({
            value: `:${name}`,
            label: name || t(`studio.work.unassigned.${kind}`),
          })),
        ]}
      />
    );
  });
  const board = ui.mode === 'board';
  const lanes = board && (
    <Select
      key="lanes"
      label={t('studio.work.lanes')}
      labelHidden={!narrow}
      value={ui.lanes ?? 'milestone'}
      onChange={(value) => onUi({ ...ui, lanes: value as BoardLanes })}
      options={laneChoices.map((value) => ({ value, label: t(`studio.work.lanes.${value}`) }))}
    />
  );
  const choices = [...selectors, lanes];
  return (
    <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
      <ViewSwitch mode={ui.mode} onMode={(mode) => onUi({ ...ui, mode })} narrow={narrow} />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: narrow
            ? 'minmax(0, 1fr) auto'
            : `minmax(0, 1.4fr) repeat(${board ? 3 : 2}, minmax(0, 1fr))`,
          gap: 'var(--space-2)',
          alignItems: 'center',
        }}
      >
        <div style={{ minInlineSize: 0 }}>
          <label htmlFor={searchId} style={visuallyHidden}>
            {t('studio.work.search')}
          </label>
          <TextField
            id={searchId}
            type="search"
            value={ui.filters.query}
            placeholder={t('studio.work.search')}
            onChange={(query) => onUi({ ...ui, filters: { ...ui.filters, query } })}
          />
        </div>
        {narrow ? (
          <Button
            variant="secondary"
            icon="filter"
            aria-haspopup="dialog"
            aria-expanded={sheet}
            onClick={(event) => {
              event.currentTarget.focus();
              setSheet(true);
            }}
            style={target}
          >
            {count ? t('studio.work.filter.count', { count }) : t('studio.work.filters')}
          </Button>
        ) : (
          choices
        )}
      </div>
      {narrow && sheet && (
        <Sheet title={t('studio.work.filters')} onClose={() => setSheet(false)}>
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>{choices}</div>
        </Sheet>
      )}
    </div>
  );
}
