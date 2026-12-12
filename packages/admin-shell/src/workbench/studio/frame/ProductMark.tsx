// The top bar's start: the mark on a soft tile, "Studio" small above the product's name (the name
// alone on a phone), and the branch when it is not main. The mark is served by the CLI and asked for
// with no referrer, the way the fonts are; one that doesn't load leaves the tile empty.
import { workbenchApi } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import type { StudioProduct } from '../types.ts';

/** Where the work is: the branch in mono on a quiet fill. */
const where = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'calc(var(--space-1) * 1.5)',
  blockSize: 'calc(var(--space-6) + var(--space-1))',
  paddingInline: 'var(--space-2)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--surface-hover)',
  color: 'var(--text-muted)',
  fontSize: 'var(--font-size-label)',
} as const;

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

function Mark({ compact }: { compact: boolean }) {
  const size = compact ? 'calc(var(--space-6) + var(--space-1) * 1.5)' : 'var(--space-8)';
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'grid',
        placeItems: 'center',
        flexShrink: 0,
        inlineSize: `calc(${size} + var(--space-2))`,
        blockSize: `calc(${size} + var(--space-2))`,
        borderRadius: 'var(--radius-md)',
        background: 'var(--surface-sunken)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
      }}
    >
      <img
        src={workbenchApi.mark}
        alt=""
        referrerPolicy="no-referrer"
        decoding="async"
        draggable={false}
        style={{ display: 'block', inlineSize: size, blockSize: size }}
        onError={(event) => {
          event.currentTarget.style.visibility = 'hidden';
        }}
      />
    </span>
  );
}

export function ProductMark({
  product,
  compact,
  onProject,
}: {
  product: StudioProduct;
  compact: boolean;
  onProject?: () => void;
}) {
  const t = useT();
  const name = (
    <span data-chrome-line="" translate="no" title={product.name} style={clip}>
      {product.name}
    </span>
  );
  const strong = {
    fontFamily: 'var(--font-display)',
    fontSize: 'var(--font-size-body)',
    fontWeight: 'var(--weight-semibold)',
    color: 'var(--text-strong)',
  } as const;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        minInlineSize: 0,
        flex: '0 1 auto',
      }}
    >
      <Mark compact={compact} />
      <span style={{ display: 'grid', lineHeight: 1.15, minInlineSize: 0 }}>
        {!compact && (
          <span
            style={{
              fontSize: 'var(--font-size-caption)',
              color: 'var(--text-muted)',
              letterSpacing: '0.02em',
            }}
          >
            {t('studio.frame.title')}
          </span>
        )}
        {onProject ? (
          <Button
            onClick={onProject}
            variant="ghost"
            size="sm"
            iconEnd="chevron-down"
            aria-label={t('studio.frame.project', { name: product.name })}
            style={{
              ...strong,
              minInlineSize: 0,
              justifyContent: 'flex-start',
              paddingInline: 0,
              blockSize: 'auto',
            }}
          >
            {name}
          </Button>
        ) : (
          <strong style={{ ...strong, minInlineSize: 0, display: 'inline-flex' }}>{name}</strong>
        )}
      </span>
      {!compact && product.branch !== 'main' && (
        <span style={where}>
          <Icon name="git-branch" size="var(--icon-sm)" />
          <span
            translate="no"
            title={t('studio.frame.branch')}
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-body)' }}
          >
            {product.branch}
          </span>
        </span>
      )}
    </span>
  );
}
