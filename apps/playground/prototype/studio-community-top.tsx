// Draft C3 and C4: the top bar's community parts (the version chip, the flag, the heart and its dot)
// and the heart's small panel. Props in, UI out; nothing is wired.
import type { CSSProperties } from 'react';
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { overlayCard } from '../../../packages/admin-shell/src/components/dialog.ts';
import { Icon } from '../../../packages/admin-shell/src/components/Icon.tsx';
import { IconButton } from '../../../packages/admin-shell/src/components/IconButton.tsx';
import { bodyText, captionText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextField } from '../../../packages/admin-shell/src/components/TextField.tsx';
import { VersionChipButton } from '../../../packages/admin-shell/src/workbench/studio/community/VersionChip.tsx';
import { useCommunityT } from './studio-community-words.ts';

const tap = () => {};
const iconSize = {
  width: 'calc(var(--control-sm) + var(--space-1))',
  height: 'calc(var(--control-sm) + var(--space-1))',
};

export interface CommunityTop {
  chip?: 'new' | 'security';
  dot?: boolean;
  /** Which lines the heart's panel still shows; absent, the panel is closed. */
  panel?: { star: boolean; letter: 'ask' | 'sent' | 'done' };
  email: string;
  phone: boolean;
}

/** The chip, the flag and the heart, in the top bar's end. */
export function CommunityTopParts({ chip, dot, panel, email, phone }: CommunityTop) {
  const t = useCommunityT();
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
      {chip && <VersionChipButton security={chip === 'security'} phone={phone} onClick={tap} />}
      <IconButton icon="flag" label={t('community.flag')} quiet style={iconSize} onClick={tap} />
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <IconButton
          icon="heart"
          label={t(dot ? 'community.heart.dot' : 'community.heart')}
          quiet
          pressed={Boolean(panel)}
          aria-expanded={Boolean(panel)}
          style={iconSize}
          onClick={tap}
        />
        {dot && <span aria-hidden="true" style={dotStyle} />}
        {panel && <HeartPanel {...panel} email={email} />}
      </span>
    </span>
  );
}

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

/** What the person hasn't done yet: the star, the letter, or both. Each line goes once done. */
function HeartPanel({
  star,
  letter,
  email,
}: NonNullable<CommunityTop['panel']> & { email: string }) {
  const t = useCommunityT();
  const gets = ['news', 'recipes', 'featured', 'early', 'poll'];
  return (
    <section role="dialog" aria-label={t('community.heart.title')} style={panelCard}>
      <h2 style={heading}>{t('community.heart.title')}</h2>
      {star && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <p style={{ ...bodyText, margin: 0, display: 'flex', gap: 'var(--space-2)' }}>
            <Icon name="star" size="var(--icon-md)" />
            <span>{t('community.heart.star')}</span>
          </p>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Button size="sm" variant="secondary" icon="external-link" onClick={tap}>
              {t('community.heart.star.go')}
            </Button>
            <Button size="sm" variant="ghost" onClick={tap}>
              {t('community.heart.star.done')}
            </Button>
          </span>
        </div>
      )}
      {letter === 'ask' && (
        <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
          <h3 style={{ ...heading, display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            <Icon name="mail" size="var(--icon-md)" />
            {t('community.heart.letter')}
          </h3>
          <p style={{ ...captionText, margin: 0 }}>{t('community.heart.letter.gets')}</p>
          <ul style={{ ...bodyText, margin: 0, paddingInlineStart: 'var(--space-5)' }}>
            {gets.map((key) => (
              <li key={key}>{t(`community.heart.letter.${key}`)}</li>
            ))}
          </ul>
          <TextField
            label={t('community.heart.email')}
            type="email"
            value={email}
            help={t('community.heart.email.help')}
            onChange={tap}
          />
          <span>
            <Button size="sm" onClick={tap}>
              {t('community.heart.subscribe')}
            </Button>
          </span>
        </div>
      )}
      {letter === 'sent' && (
        <div style={{ display: 'grid', gap: 'var(--space-1)' }}>
          <h3 style={{ ...heading, display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            <Icon name="mail" size="var(--icon-md)" />
            {t('community.heart.check')}
          </h3>
          <p style={{ ...bodyText, margin: 0 }}>{t('community.heart.check.note', { email })}</p>
        </div>
      )}
    </section>
  );
}
