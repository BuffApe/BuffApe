import { formatNumber, isRtl } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { NARROW_BELOW, usePrototypeNarrow } from '../frame/layout.ts';
import { PreviewToolbar, type PreviewToolbarProps } from './PrototypePreviewToolbar.tsx';

export interface PreviewPlay {
  step: number;
  total: number;
  caption: string;
  pending?: boolean;
  onStep: (step: number) => void;
}

export type PrototypePreviewProps = PreviewToolbarProps & {
  app: ReactNode;
  play?: PreviewPlay;
};

// The server has no frame measurement. The browser draws the phone border correctly before hydration.
const previewBorder = `
[data-preview-device]:not([data-preview-device="unframed"]) {
  border: var(--border-width-panel) solid var(--border-default);
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-panel);
}
@media (width < ${NARROW_BELOW}px) {
  [data-preview-device]:not([data-prototype-layout-known] *) {
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
}`;

/** The product app and its toolbar fill the page's preview area. */
export function PrototypePreview({ app, play, ...props }: PrototypePreviewProps) {
  const t = useT();
  const narrow = usePrototypeNarrow();
  const desktop = !narrow && props.device === 'desktop';
  return (
    <div
      data-section="app"
      style={{
        display: 'grid',
        gridTemplateRows: 'auto minmax(0, 1fr)',
        minBlockSize: 0,
        minInlineSize: 0,
      }}
    >
      <style>{previewBorder}</style>
      <PreviewToolbar {...props} narrow={narrow} />
      {/* The step bar has its own row under the device, so it never covers the app. */}
      <div
        style={{
          display: 'grid',
          gridTemplateRows: play
            ? `${desktop ? 'minmax(0, auto)' : 'minmax(0, 1fr)'} auto`
            : 'minmax(0, 1fr)',
          gridTemplateColumns: 'minmax(0, 1fr)',
          alignContent: 'start',
          justifyItems: 'center',
          rowGap: 'var(--space-2)',
          minBlockSize: 0,
          padding: narrow ? 0 : 'var(--space-3)',
        }}
      >
        <section
          data-preview-device={narrow ? 'unframed' : props.device}
          aria-label={t('simple.frame')}
          style={{
            position: 'relative',
            boxSizing: 'border-box',
            minBlockSize: 0,
            minInlineSize: 0,
            blockSize: desktop ? 'auto' : '100%',
            maxBlockSize: '100%',
            maxInlineSize: '100%',
            inlineSize: narrow || desktop ? '100%' : undefined,
            alignSelf: desktop ? 'start' : undefined,
            aspectRatio: narrow
              ? undefined
              : desktop
                ? '16 / 10'
                : props.device === 'tablet'
                  ? '3 / 4'
                  : '9 / 19',
            overflow: 'hidden',
            background: 'var(--surface-canvas)',
          }}
        >
          <div style={{ blockSize: '100%', overflow: 'auto' }}>{app}</div>
        </section>
        {play && <PreviewPlayer {...play} narrow={narrow} />}
      </div>
    </div>
  );
}

function PreviewPlayer({
  step,
  total,
  caption,
  pending,
  onStep,
  narrow,
}: PreviewPlay & { narrow: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const rtl = isRtl(locale);
  return (
    <section
      data-prototype-focus-group
      aria-label={t('simple.player')}
      data-preview-player
      style={{
        boxSizing: 'border-box',
        inlineSize: narrow ? 'calc(100% - var(--space-4))' : '100%',
        maxInlineSize: 'calc(var(--space-6) * 24)',
        marginBlockEnd: narrow ? 'var(--space-2)' : 0,
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2)',
        background: 'var(--surface-panel)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <Button
        variant="secondary"
        icon={rtl ? 'chevron-right' : 'chevron-left'}
        disabled={step === 0}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending) onStep(step - 1);
        }}
      >
        {t('simple.player.back')}
      </Button>
      <span aria-live="polite" style={{ display: 'grid', textAlign: 'center', minInlineSize: 0 }}>
        <strong style={{ ...captionText, color: 'var(--text-strong)' }}>
          {t('simple.try.step', {
            n: formatNumber(locale, step + 1),
            total: formatNumber(locale, total),
          })}
        </strong>
        <span style={{ ...captionText, overflowWrap: 'anywhere' }}>{caption}</span>
      </span>
      <Button
        variant="tonal"
        iconEnd={rtl ? 'chevron-left' : 'chevron-right'}
        disabled={step >= total - 1}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (!pending) onStep(step + 1);
        }}
      >
        {t('simple.player.next')}
      </Button>
    </section>
  );
}
