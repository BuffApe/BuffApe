// The development level as a quiet pill in the top bar: the level's picture and name, and a menu of
// the four levels. The pill shows the level in effect, else the selection. Its name for a screen
// reader, and its tooltip, also say a save in flight or its last answer, or that the level in
// effect could not be read. More options opens the level's full sheet.
import { useT } from '@buffcore/i18n/react';
import { useContext, useEffect, useRef, useState } from 'react';
import { visuallyHidden } from '../../../components/field.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import type { Level } from '../types.ts';
import { LevelChoices } from './LevelChoices.tsx';
import { ModeMenu } from './ModeMenu.tsx';
import { MODE_ICON, MODE_TONE } from './mode-look.ts';

/** The level's words for the pill's name: the level in effect, or the selection said as not yet in effect. */
function useLevelCue(level: Level) {
  const t = useT();
  const facts = useContext(LevelChoiceContext);
  const choice: LevelChoice = facts ?? { proposed: level, status: 'unknown' };
  const shown = choice.effective ?? choice.proposed;
  const name = shown && t(`studio.frame.level.${shown}`);
  const label =
    choice.effective !== undefined
      ? name
      : name === undefined
        ? t('studio.level.unknown')
        : t(
            choice.status === 'pending'
              ? 'studio.level.bar.saving'
              : 'studio.level.bar.unconfirmed',
            { level: name },
          );
  // The last save's answer is in the name too, so a closed menu is not silent about it.
  const cue =
    choice.status === 'refused'
      ? t('studio.level.bar.refused', { level: label })
      : choice.status === 'partial'
        ? t('studio.level.bar.partial', { level: label })
        : label;
  return { choice, shown, cue: cue ?? '' };
}

/** A small dot on the picture when the last save was refused or saved with a note. */
const flag = {
  position: 'absolute',
  insetBlockStart: 'calc(var(--space-1) * -1)',
  insetInlineEnd: 'calc(var(--space-1) * -1)',
  inlineSize: 'var(--space-2)',
  blockSize: 'var(--space-2)',
  borderRadius: 'var(--radius-pill)',
  background: 'var(--attention-solid)',
  boxShadow: '0 0 0 2px var(--surface-canvas)',
} as const;

export function ModePill({
  level,
  onLevel,
  agent,
  compact,
  sheet,
  onSheet,
}: {
  level: Level;
  onLevel?: (level: Level) => void;
  /** The default agent's name, as the menu and the sheet say it. */
  agent?: string;
  compact: boolean;
  /** The full sheet (More options, or the settings' level row). */
  sheet: boolean;
  onSheet: (open: boolean) => void;
}) {
  const t = useT();
  const { choice, shown, cue } = useLevelCue(level);
  const [open, setOpen] = useState(false);
  const pill = useRef<HTMLButtonElement>(null);
  // A pick that saves closes the menu; a refused or partial one keeps it open with its line.
  const last = useRef(choice.status);
  useEffect(() => {
    if (last.current === 'pending' && choice.status === 'saved') setOpen(false);
    last.current = choice.status;
  }, [choice.status]);
  const saving = choice.status === 'pending';
  const flagged = choice.status === 'refused' || choice.status === 'partial';
  const label = t('studio.level.chip', { level: cue });
  return (
    <>
      <span
        style={{ position: 'relative', display: 'inline-flex', flexShrink: 0, minInlineSize: 0 }}
      >
        <button
          ref={pill}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={label}
          title={label}
          onClick={() => setOpen((was) => !was)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--space-2)',
            boxSizing: 'border-box',
            blockSize: compact ? 'var(--target)' : 'var(--control-sm)',
            minInlineSize: compact ? 'var(--target)' : 0,
            maxInlineSize: '100%',
            paddingInline: compact ? 'var(--space-2)' : 'var(--space-3) var(--space-2)',
            borderRadius: 'var(--radius-pill)',
            border: 'var(--border-width-hairline) solid var(--border-default)',
            background: open ? 'var(--surface-hover)' : 'var(--surface-card)',
            color: 'var(--text-strong)',
            font: 'inherit',
            fontSize: 'var(--font-size-label)',
            fontWeight: 'var(--weight-medium)',
            whiteSpace: 'nowrap',
            cursor: 'pointer',
          }}
        >
          <span
            style={{
              position: 'relative',
              display: 'inline-flex',
              color: shown ? MODE_TONE[shown].ink : 'var(--text-muted)',
              ...(saving && { animation: 'ac-spin 900ms linear infinite' }),
            }}
          >
            <Icon
              name={saving ? 'loader-circle' : shown ? MODE_ICON[shown] : 'circle-help'}
              size="var(--icon-sm)"
            />
            {flagged && !saving && <span aria-hidden="true" data-flag="" style={flag} />}
          </span>
          {/* On a phone the picture stands alone; the words stay for a screen reader. */}
          <span
            data-chrome-line=""
            style={compact ? visuallyHidden : { overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {shown ? t(`studio.frame.level.${shown}`) : t('studio.level.unknown')}
          </span>
          <Icon
            name={open ? 'chevron-up' : 'chevron-down'}
            size="var(--icon-sm)"
            style={{ color: 'var(--text-muted)' }}
          />
        </button>
        {open && (
          <ModeMenu
            store={choice}
            onLevel={onLevel}
            agent={agent}
            compact={compact}
            onClose={() => setOpen(false)}
            onMore={() => {
              // The sheet hands focus back to the pill, never to the menu that leaves.
              pill.current?.focus();
              setOpen(false);
              onSheet(true);
            }}
          />
        )}
      </span>
      {sheet && (
        <Sheet title={t('studio.level.title')} onClose={() => onSheet(false)}>
          <LevelChoices store={choice} onLevel={onLevel} agent={agent} />
        </Sheet>
      )}
    </>
  );
}
