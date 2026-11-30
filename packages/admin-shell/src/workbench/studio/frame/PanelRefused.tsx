import { useT } from '@buffcore/i18n/react';
import { useId } from 'react';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import type { TurnControls } from './panelControls.ts';
import { isPrivateTarget, isRedactedTarget, type PanelMessage } from './panelLines.ts';

// The buttons sit on the banner's tint, so they read in the banner's own text colour: the muted and
// disabled text colours are tuned for the page, and fall below 4.5:1 on the tint in dark mode.
const buttonStyle = {
  color: 'var(--text-body)',
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-md)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-2)',
} as const;

const SHOWN = 300;

/**
 * What to do about the call the agent was refused. Both buttons are ordinary messages to the
 * agent, sent with the person's own authority: the studio grants nothing and runs nothing.
 */
export function PanelRefused({
  tool,
  turn,
  completed,
}: {
  tool: NonNullable<PanelMessage['tool']>;
  turn?: TurnControls;
  completed?: boolean;
}) {
  const t = useT();
  const hidden = isPrivateTarget(tool.targets);
  const helpId = useId();
  const whole = Array.from(tool.targets.join(', ').replace(/[\p{Cc}\p{Cf}]/gu, ''));
  const cut = whole.length > SHOWN;
  // A cut or already redacted target no longer names the operation that was refused.
  const short = cut || isRedactedTarget(tool.targets);
  const target = cut ? `${whole.slice(0, SHOWN).join('')}…` : whole.join('');
  const operation = hidden
    ? t('studio.frame.refused.hidden')
    : t(`studio.frame.refused.op.${tool.verb}`, { target });
  // Only a read or a command is worth asking for again: the others were refused for the same access.
  // A shortened or redacted target is never sent back.
  const foreground = tool.reason === 'redirect' || tool.reason === 'taskOutput';
  const again = !hidden && !short && !foreground && (tool.verb === 'read' || tool.verb === 'ran');
  const say = turn?.onSay;
  if (completed)
    return (
      <li>
        <Banner tone="neutral">
          <p style={{ margin: 0 }}>{t('studio.frame.refused.continued')}</p>
        </Banner>
      </li>
    );
  return (
    <li>
      <Banner tone="attention" icon="lock" title={t('studio.frame.refused.title')}>
        <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{operation}</p>
        {!tool.reason && <p style={{ margin: 0 }}>{t('studio.frame.lines.refused')}</p>}
        <p id={helpId} style={{ margin: 0 }}>
          {t(
            again
              ? 'studio.frame.refused.helpAgain'
              : short && !hidden
                ? 'studio.frame.refused.helpShort'
                : 'studio.frame.refused.help',
          )}
        </p>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {again && (
            <Button
              size="md"
              variant="secondary"
              icon="rotate-ccw"
              style={buttonStyle}
              aria-describedby={helpId}
              disabled={!say}
              onClick={() => say?.(t('studio.frame.refused.sayAgain', { operation }))}
            >
              {t('studio.frame.refused.again')}
            </Button>
          )}
          <Button
            size="md"
            variant="ghost"
            style={buttonStyle}
            aria-describedby={helpId}
            disabled={!say}
            onClick={() => say?.(t('studio.frame.refused.saySkip', { operation }))}
          >
            {t('studio.frame.refused.skip')}
          </Button>
        </span>
      </Banner>
    </li>
  );
}
