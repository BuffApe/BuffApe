// A mark's number and its kind's icon, the same on the screen, in the list and in the queued card.
import type { IconName } from '../../../components/icons.ts';
import type { MarkKind } from './marks.ts';

export const KIND_ICON: Record<MarkKind, IconName> = {
  comment: 'message-square',
  area: 'layers',
  draw: 'pencil',
};

export function MarkNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 'var(--space-6)',
        height: 'var(--space-6)',
        boxSizing: 'border-box',
        borderRadius: 'var(--radius-pill)',
        background: 'var(--info-solid)',
        color: 'var(--info-on-solid)',
        border: 'var(--border-width-hairline) solid var(--surface-panel)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 'var(--font-size-caption)',
        fontWeight: 'var(--weight-bold)',
        lineHeight: 1,
      }}
    >
      {n}
    </span>
  );
}
