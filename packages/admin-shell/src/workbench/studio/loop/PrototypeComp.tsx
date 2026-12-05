// "The look, on three screens": the comp's deciding screens beside the brand's references, with one
// primary action, Approve the look (a person's, at every level). Props in, UI out.
import type { FirstSurface } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { ActionBar } from '../../../components/ActionBar.tsx';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { bodyText, captionText } from '../../../components/styles.ts';
import { useNarrow } from '../../../use-narrow.ts';
import { NARROW_BELOW, useDarkMode } from '../frame/layout.ts';
import { RightAction } from '../frame/RightAction.tsx';
import type { DesignResult } from './useDesignApproval.ts';

export interface CompScreen {
  key: string;
  title: string;
  /** Object addresses of the screen's pictures, light and dark, once read. */
  light?: string;
  dark?: string;
}

export interface PrototypeCompProps {
  surface: FirstSurface;
  width: number;
  screens: readonly CompScreen[];
  /** Reference pictures' addresses, in `design/references.md`'s order: screen n beside the nth. */
  references: readonly (string | undefined)[];
  approved: boolean;
  /** Who approved it (git's user.email), once approved. */
  approvedBy?: string;
  /** Why the look is not approved: a host's refusal, in the words the other approvals show. */
  why?: string;
  needsRight?: 'approve';
  result?: DesignResult;
  onApprove?: () => void;
  /** Back to the app, when the person opened an approved comp. */
  onClose?: () => void;
}

const frame = {
  display: 'block',
  inlineSize: '100%',
  border: 'var(--border-width-hairline) solid var(--border-hairline)',
  borderRadius: 'var(--radius-panel)',
  boxSizing: 'border-box',
} as const;

/** The page's own title, as a page heading draws it. */
const heading = {
  margin: 0,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-heading-3)',
  lineHeight: 'var(--line-height-heading-3)',
  fontWeight: 'var(--weight-heading)',
  letterSpacing: 'var(--tracking-tight)',
  color: 'var(--text-strong)',
  overflowWrap: 'anywhere',
} as const;

export function PrototypeComp(props: PrototypeCompProps) {
  const { screens, references, approved, surface, width } = props;
  const t = useT();
  const phone = useNarrow(NARROW_BELOW);
  const dark = useDarkMode();
  return (
    <section
      data-prototype-comp
      aria-labelledby="prototype-comp-title"
      style={{ display: 'grid', gap: 'var(--space-6)', padding: 'var(--space-4)', minWidth: 0 }}
    >
      <header style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <h2 id="prototype-comp-title" style={heading}>
          {t('studio.comp.title')}
        </h2>
        <p style={{ ...bodyText, margin: 0, color: 'var(--text-muted)' }}>
          {t('studio.comp.intro')}
        </p>
        <p style={{ ...captionText, margin: 0 }}>
          {t(surface === 'phone' ? 'studio.comp.phone' : 'studio.comp.desktop', { width })}
        </p>
      </header>
      {screens.map((screen, i) => (
        <section
          key={screen.key}
          aria-label={screen.title}
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: phone ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr)',
          }}
        >
          <div
            style={{ display: 'grid', gap: 'var(--space-2)', minWidth: 0, alignContent: 'start' }}
          >
            <strong style={{ ...bodyText, color: 'var(--text-strong)' }}>{screen.title}</strong>
            <ScreenPicture screen={screen} dark={dark} />
          </div>
          <div style={{ display: 'grid', gap: 'var(--space-2)', alignContent: 'start' }}>
            <span style={captionText}>{t('studio.comp.reference', { n: i + 1 })}</span>
            {references[i] ? (
              <img
                src={references[i]}
                alt={t('studio.comp.reference', { n: i + 1 })}
                style={frame}
              />
            ) : (
              <ReferencePlaceholder variant={i} label={t('studio.comp.noReference')} />
            )}
          </div>
        </section>
      ))}
      <CompActions {...props} approved={approved} />
    </section>
  );
}

function ScreenPicture({ screen, dark }: { screen: CompScreen; dark: boolean }) {
  const t = useT();
  const src = (dark && screen.dark) || screen.light || screen.dark;
  if (src) return <img src={src} alt={screen.title} style={frame} />;
  return (
    <div
      role="img"
      aria-label={t('studio.comp.noPicture')}
      style={{ ...frame, aspectRatio: '16 / 10', background: 'var(--surface-sunken)' }}
    />
  );
}

function CompActions({
  approved,
  approvedBy,
  why,
  needsRight,
  result,
  onApprove,
  onClose,
}: PrototypeCompProps) {
  const t = useT();
  return (
    <ActionBar
      secondary={
        onClose && (
          <Button variant="ghost" size="lg" onClick={onClose}>
            {t('studio.comp.back')}
          </Button>
        )
      }
      status={
        <span style={captionText}>
          {approved
            ? t('studio.comp.approvedBy', { by: approvedBy ?? '' })
            : (result?.output ?? why ?? t('studio.comp.change'))}
        </span>
      }
      primary={
        approved ? (
          <Badge tone="success">{t('studio.comp.approved')}</Badge>
        ) : (
          <RightAction
            size="lg"
            icon="shield-check"
            needsRight={needsRight}
            loading={result?.busy}
            disabled={!onApprove}
            onClick={onApprove}
          >
            {t('studio.comp.approve')}
          </RightAction>
        )
      }
    />
  );
}

/** A neutral stand-in where `design/references.md` names no picture: shapes, never a product. */
function ReferencePlaceholder({ variant, label }: { variant: number; label: string }) {
  const tones = ['var(--brand-tint)', 'var(--info-tint)', 'var(--success-tint)'];
  return (
    <div
      role="img"
      aria-label={label}
      data-comp-placeholder
      style={{
        ...frame,
        aspectRatio: '4 / 3',
        position: 'relative',
        overflow: 'hidden',
        background: tones[variant % tones.length],
      }}
    >
      <div
        style={{
          position: 'absolute',
          insetInlineStart: '12%',
          insetBlockStart: '18%',
          width: '46%',
          height: '58%',
          background: 'var(--surface-card, var(--surface-panel))',
          borderRadius: 'var(--radius-panel)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          insetInlineEnd: '10%',
          insetBlockEnd: '14%',
          width: '30%',
          aspectRatio: '1',
          background: 'var(--surface-pressed)',
          borderRadius: 'var(--radius-pill)',
        }}
      />
    </div>
  );
}
