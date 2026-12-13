// The heart's views, as the approved C1 scenes draw them (`studio-community-top.tsx`): the icon with
// its dot, and the small panel under the top bar with what the person hasn't done yet. Props in,
// UI out; `HeartButton.tsx` wires them to the studio's server.
import { useT } from '@buffcore/i18n/react';
import type { CSSProperties } from 'react';
import { Button } from '../../../components/Button.tsx';
import { overlayCard } from '../../../components/dialog.ts';
import { Icon } from '../../../components/Icon.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';

const iconSize = {
  width: 'calc(var(--control-sm) + var(--space-1))',
  height: 'calc(var(--control-sm) + var(--space-1))',
};

const dotStyle: CSSProperties = {
  position: 'absolute',
  insetBlockStart: 'var(--space-1)',
  insetInlineEnd: 'var(--space-1)',
  inlineSize: 'var(--space-2)',
  blockSize: 'var(--space-2)',
  borderRadius: 'var(--radius-pill)',
  background: 'var(--brand-solid)',
  boxShadow: '0 0 0 var(--border-width-control) var(--surface-canvas)',
  pointerEvents: 'none',
};

const panelCard: CSSProperties = {
  ...overlayCard,
  // Under the top bar, at its end: a small panel, not a sheet.
  position: 'fixed',
  insetBlockStart: 'calc(var(--height-top-bar) + var(--space-2))',
  insetInlineEnd: 'var(--space-3)',
  zIndex: 40,
  width: 'min(calc(var(--space-6) * 15), calc(100vw - var(--space-3) * 2))',
  maxHeight: 'calc(100dvh - var(--height-top-bar) - var(--space-4))',
  overflowY: 'auto',
  display: 'grid',
  gap: 'var(--space-4)',
  textAlign: 'start',
};
const heading: CSSProperties = {
  margin: 0,
  fontSize: 'var(--font-size-body)',
  fontWeight: 'var(--weight-bold)',
  color: 'var(--text-strong)',
};
const lineHeading: CSSProperties = {
  ...heading,
  display: 'flex',
  gap: 'var(--space-2)',
  alignItems: 'center',
};

export interface HeartPanelProps {
  /** The star line shows. */
  star: boolean;
  /** The letter line: its question, "Check your email" once sent, or gone. */
  letter: 'ask' | 'sent' | null;
  email: string;
  /** The sign-up didn't go out: the line says so and stays. */
  failed?: boolean;
  onEmail: (email: string) => void;
  /** Star on GitHub (opens the repository) or Already did. */
  onStar: (open: boolean) => void;
  onSubscribe: () => Promise<unknown>;
  onClose: () => void;
}

export interface HeartViewProps {
  dot: boolean;
  /** The panel's lines; absent, the panel is closed. */
  panel?: HeartPanelProps;
  onToggle: () => void;
}

/** The heart in the top bar, its dot, and its panel while open. */
export function HeartView({ dot, panel, onToggle }: HeartViewProps) {
  const t = useT();
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <IconButton
        icon="heart"
        label={t(dot ? 'studio.heart.dot' : 'studio.heart')}
        quiet
        pressed={Boolean(panel)}
        aria-expanded={Boolean(panel)}
        style={iconSize}
        onClick={onToggle}
      />
      {dot && <span aria-hidden="true" style={dotStyle} />}
      {panel && <HeartPanel {...panel} />}
    </span>
  );
}

const GETS = ['news', 'recipes', 'featured', 'early', 'poll'];

/** What the person hasn't done yet: the star, the letter, or both. Each line goes once done. */
export function HeartPanel(props: HeartPanelProps) {
  const t = useT();
  const { star, letter, email, failed, onEmail, onStar, onSubscribe, onClose } = props;
  return (
    <section
      role="dialog"
      aria-label={t('studio.heart.title')}
      style={panelCard}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <h2 style={heading}>{t('studio.heart.title')}</h2>
      {star && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <p style={{ ...bodyText, margin: 0, display: 'flex', gap: 'var(--space-2)' }}>
            <Icon name="star" size="var(--icon-md)" />
            <span>{t('studio.heart.star')}</span>
          </p>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Button size="sm" variant="secondary" icon="external-link" onClick={() => onStar(true)}>
              {t('studio.heart.star.go')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onStar(false)}>
              {t('studio.heart.star.done')}
            </Button>
          </span>
        </div>
      )}
      {letter === 'ask' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <h3 style={lineHeading}>
            <Icon name="mail" size="var(--icon-md)" />
            {t('studio.heart.letter')}
          </h3>
          <p style={{ ...captionText, margin: 0 }}>{t('studio.heart.letter.gets')}</p>
          <ul style={{ ...bodyText, margin: 0, paddingInlineStart: 'var(--space-5)' }}>
            {GETS.map((key) => (
              <li key={key}>{t(`studio.heart.letter.${key}`)}</li>
            ))}
          </ul>
          <TextField
            label={t('studio.heart.email')}
            type="email"
            value={email}
            help={t('studio.heart.email.help')}
            error={failed ? t('studio.heart.failed') : undefined}
            onChange={onEmail}
          />
          <span>
            <Button size="sm" disabled={!email.trim()} onClick={onSubscribe}>
              {t('studio.heart.subscribe')}
            </Button>
          </span>
        </div>
      )}
      {letter === 'sent' && (
        <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <h3 style={lineHeading}>
            <Icon name="mail" size="var(--icon-md)" />
            {t('studio.heart.check')}
          </h3>
          <p style={{ ...bodyText, margin: 0 }}>{t('studio.heart.check.note', { email })}</p>
        </div>
      )}
    </section>
  );
}
