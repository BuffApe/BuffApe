// The note box beside a mark on the screen: what it is ("Comment on Price"), its note, Remove and
// Done. The same note is the one in the change list.
import { isRtl } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { IconButton } from '../../../components/IconButton.tsx';
import { TextArea } from '../../../components/TextArea.tsx';
import { MarkNumber } from './MarkNumber.tsx';
import { type Mark, marks } from './marks.ts';
import { markWhat } from './marks-message.ts';

export const NOTE = 400;

export function PinNote({
  sheet,
  mark,
  n,
  at,
  onClose,
}: {
  sheet: string;
  mark: Mark;
  n: number;
  /** Where the box goes in the layer, in layer px. */
  at: { x: number; y: number };
  onClose: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <section
      dir={isRtl(locale) ? 'rtl' : 'ltr'}
      aria-label={t('studio.marks.mark.open', { n, what: markWhat(mark, t) })}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // The note takes Escape: it closes, and the tool stays.
        event.preventDefault();
        onClose();
      }}
      style={{
        position: 'absolute',
        // `at` is in the layer's left-to-right px: a right-to-left note's inline start is its
        // right edge, so it is placed from the left.
        top: 0,
        left: 0,
        transform: `translate(${at.x}px, ${at.y}px)`,
        inlineSize: 'min(20rem, calc(100% - var(--space-4)))',
        boxSizing: 'border-box',
        display: 'grid',
        gap: 'var(--space-3)',
        padding: 'var(--space-3)',
        background: 'var(--surface-overlay)',
        border: 'var(--border-width-hairline) solid var(--border-default)',
        borderRadius: 'var(--radius-panel)',
        boxShadow: 'var(--shadow-overlay)',
        pointerEvents: 'auto',
        cursor: 'auto',
        zIndex: 2,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
        <MarkNumber n={n} />
        <strong
          style={{
            flex: 1,
            minWidth: 0,
            color: 'var(--text-strong)',
            fontSize: 'var(--font-size-label)',
            overflowWrap: 'anywhere',
          }}
        >
          {markWhat(mark, t)}
        </strong>
        <IconButton
          icon="trash-2"
          size="sm"
          label={t('studio.marks.mark.remove', { n })}
          onClick={() => {
            marks.remove(sheet, mark.id);
            onClose();
          }}
        />
      </div>
      <TextArea
        label={t('studio.marks.mark.note', { n })}
        labelHidden
        autoFocus
        rows={2}
        maxLength={NOTE}
        value={mark.note}
        onChange={(note) => marks.update(sheet, mark.id, { note })}
      />
      <Button size="sm" variant="secondary" style={{ justifySelf: 'end' }} onClick={onClose}>
        {t('studio.marks.pin.done')}
      </Button>
    </section>
  );
}
