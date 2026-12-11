// The development level as a quiet chip in the top bar: its words (the level in effect, or the
// selection not yet in effect, and the last save's answer), and the sheet with the level's choices.
import { useT } from '@buffcore/i18n/react';
import { useContext } from 'react';
import { Button } from '../../../components/Button.tsx';
import { visuallyHidden } from '../../../components/field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import type { Level } from '../types.ts';
import { LevelChoices } from './LevelChoices.tsx';

/** The level's words on the chip: the level in effect, or the selection said as not yet in effect. */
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
  // The last save's answer shows on the chip too, so a closed sheet is not silent about it.
  const said =
    choice.status === 'refused'
      ? t('studio.level.bar.refused', { level: label })
      : choice.status === 'partial'
        ? t('studio.level.bar.partial', { level: label })
        : label;
  const cue = choice.neverAsk ? t('studio.level.neverAsk.chip', { level: said }) : said;
  return { choice, cue: cue ?? '' };
}

/** The level as a quiet chip; it opens the level's choices. */
export function LevelChip({
  level,
  onLevel,
  agent,
  compact,
  open,
  onOpen,
}: {
  level: Level;
  onLevel?: (level: Level) => void;
  /** The default agent's name, as the rows say it. */
  agent?: string;
  compact: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const t = useT();
  const { choice, cue } = useLevelCue(level);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        icon={compact ? 'sliders-horizontal' : undefined}
        iconEnd={compact ? undefined : 'chevron-down'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('studio.level.chip', { level: cue })}
        title={compact ? t('studio.level.chip', { level: cue }) : undefined}
        onClick={() => onOpen(true)}
        style={{
          minInlineSize: compact ? 'var(--control-md)' : 0,
          maxInlineSize: compact ? 'var(--control-md)' : '100%',
          paddingInline: compact ? 0 : undefined,
          justifyContent: 'center',
        }}
      >
        <span
          style={compact ? visuallyHidden : { overflow: 'hidden', textOverflow: 'ellipsis' }}
          data-chrome-line=""
        >
          {cue}
        </span>
      </Button>
      {open && (
        <Sheet title={t('studio.level.title')} onClose={() => onOpen(false)}>
          <LevelChoices store={choice} onLevel={onLevel} agent={agent} />
        </Sheet>
      )}
    </>
  );
}
