// The running turn paused on a command its step doesn't allow: one card at the end of the chat, with
// the exact command and the person's answers. Views are props in, UI out; the server checks the
// right, the Origin and that this card is still the one the turn waits on.
import { useT } from '@buffcore/i18n/react';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { IconName } from '../../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { chatCard } from './AllowFolderCard.tsx';
import type { AskAnswer, Asking } from './panelControls.ts';
import { folderButtonStyle } from './TurnControls.tsx';

export type { AskAnswer } from './panelControls.ts';

export const askFine: CSSProperties = {
  ...captionText,
  margin: 0,
  fontWeight: 'var(--weight-regular)',
};
export const askCommand: CSSProperties = {
  ...monoText,
  margin: 0,
  padding: 'var(--space-2) var(--space-3)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-sunken)',
  border: 'var(--border-width-hairline) solid var(--border-hairline)',
  color: 'var(--text-strong)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
};

/** The card's first line: an icon and a few strong words. */
export function AskTitle({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <p
      style={{
        ...bodyText,
        margin: 0,
        fontWeight: 'var(--weight-semibold)',
        color: 'var(--text-strong)',
        display: 'flex',
        gap: 'var(--space-2)',
        alignItems: 'center',
      }}
    >
      <Icon name={icon} size="var(--icon-md)" />
      <span style={{ minInlineSize: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </p>
  );
}

interface Props {
  agent: string;
  asking: Asking;
  /** True when the studio passed the answer on, or the refusal sentence. */
  onAnswer: (answer: AskAnswer) => Promise<true | string>;
}

export function PermissionAskCard({ agent, asking, onAnswer }: Props) {
  const t = useT();
  const [busy, setBusy] = useState<AskAnswer>();
  const [failed, setFailed] = useState<string>();
  const answer = async (choice: AskAnswer) => {
    setBusy(choice);
    setFailed(undefined);
    const result = await onAnswer(choice).catch(() => '');
    setBusy(undefined);
    if (result !== true) setFailed(result || t('studio.frame.ask.failed'));
  };
  const button = (choice: AskAnswer, variant: 'primary' | 'secondary' | 'ghost') => (
    <Button
      size="lg"
      variant={variant}
      fullWidth
      style={folderButtonStyle}
      disabled={busy !== undefined}
      onClick={() => void answer(choice)}
    >
      {t(busy === choice ? 'studio.frame.ask.answering' : `studio.frame.ask.${choice}`)}
    </Button>
  );
  return (
    <div data-permission-ask="" style={{ ...chatCard, borderColor: 'var(--brand-border)' }}>
      <AskTitle icon="key-round">{t('studio.frame.ask.title', { agent })}</AskTitle>
      <pre translate="no" style={askCommand}>
        {asking.command}
      </pre>
      <p style={{ margin: 0 }}>
        {asking.unsure
          ? t(`studio.frame.ask.unsure.${asking.unsure.why}`, {
              mention: asking.unsure.mention ?? '',
            })
          : asking.once
            ? t('studio.frame.ask.download')
            : t('studio.frame.ask.why', { parts: asking.parts.join(', ') || asking.tool })}
      </p>
      <span style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {button('once', 'primary')}
        {!asking.once && button('always', 'secondary')}
        {button('deny', 'ghost')}
      </span>
      {failed && (
        <p role="alert" style={{ margin: 0, overflowWrap: 'anywhere' }}>
          {failed}
        </p>
      )}
      {!asking.once && <p style={askFine}>{t('studio.frame.ask.fine')}</p>}
      <p role="status" style={{ ...askFine, display: 'flex', gap: 'var(--space-2)' }}>
        <Icon name="pause" size="var(--icon-sm)" style={{ marginBlockStart: '0.15em' }} />
        <span>{t('studio.frame.ask.paused')}</span>
      </p>
    </div>
  );
}
