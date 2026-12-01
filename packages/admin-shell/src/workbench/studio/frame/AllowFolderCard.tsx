import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { TurnControls } from './panelControls.ts';
import type { PanelMessage } from './panelLines.ts';
import { folderButtonStyle } from './TurnControls.tsx';

export const chatCard: CSSProperties = {
  ...bodyText,
  display: 'grid',
  gap: 'var(--space-3)',
  minInlineSize: 0,
  padding: 'var(--space-4)',
  borderRadius: 'var(--radius-panel)',
  border: 'var(--border-width-hairline) solid var(--border-default)',
  background: 'var(--surface-card, var(--surface-panel))',
};

const title = {
  ...bodyText,
  margin: 0,
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-strong)',
};
const fine = { ...captionText, margin: 0, fontWeight: 'normal' } as const;

interface Props {
  permission: NonNullable<PanelMessage['permission']>;
  agent: string;
  /** The notice's place in the chat: the server reads the folder from it, never from the page. */
  at: number;
  turn: TurnControls & { onAllowFolder: NonNullable<TurnControls['onAllowFolder']> };
}

type Step =
  | { kind: 'ask' | 'allowing' }
  | { kind: 'failed'; text: string }
  | { kind: 'allowed'; retried: boolean };

/** The folder a refused read named, with one click to allow it and one to go on without it. */
export function AllowFolderCard({ permission, agent, at, turn }: Props) {
  const t = useT();
  const [step, setStep] = useState<Step>(
    permission.allowed ? { kind: 'allowed', retried: false } : { kind: 'ask' },
  );
  if (step.kind === 'allowed')
    return (
      <li>
        <p
          role="status"
          style={{
            ...bodyText,
            margin: 0,
            color: 'var(--success-ink)',
            display: 'flex',
            gap: 'var(--space-2)',
            alignItems: 'center',
          }}
        >
          <Icon name="check" size="var(--icon-sm)" />
          {t(
            step.retried
              ? 'studio.frame.allow.retrying'
              : permission.allowed
                ? 'studio.frame.allow.done'
                : 'studio.frame.allow.askAgain',
            { agent },
          )}
        </p>
      </li>
    );
  const allow = async () => {
    setStep({ kind: 'allowing' });
    const answer = await turn.onAllowFolder(at).catch(() => '');
    if (answer !== true) {
      setStep({ kind: 'failed', text: answer || t('studio.frame.allow.failed') });
      return;
    }
    const retry = turn.onRetry;
    setStep({ kind: 'allowed', retried: !!retry });
    retry?.();
  };
  return (
    <li>
      <div style={chatCard}>
        <p style={title}>{t('studio.frame.allow.title', { agent })}</p>
        <p style={{ margin: 0 }}>{t('studio.frame.allow.why')}</p>
        <p
          translate="no"
          style={{
            ...monoText,
            margin: 0,
            padding: 'var(--space-2) var(--space-3)',
            borderRadius: 'var(--radius-control)',
            background: 'var(--surface-sunken)',
            border: 'var(--border-width-hairline) solid var(--border-hairline)',
            color: 'var(--text-strong)',
            overflowWrap: 'anywhere',
          }}
        >
          {permission.path}
        </p>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button
            size="lg"
            variant="primary"
            style={folderButtonStyle}
            disabled={step.kind === 'allowing'}
            onClick={allow}
          >
            {t(
              step.kind === 'allowing' ? 'studio.frame.allow.allowing' : 'studio.frame.allow.allow',
            )}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            style={folderButtonStyle}
            disabled={!turn.onSkip || step.kind === 'allowing'}
            onClick={turn.onSkip}
          >
            {t('studio.frame.allow.notNow')}
          </Button>
        </span>
        {step.kind === 'failed' && (
          <p
            role="alert"
            style={{ margin: 0, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}
          >
            {step.text}
          </p>
        )}
        <p style={fine}>{t('studio.frame.allow.fine')}</p>
      </div>
    </li>
  );
}
