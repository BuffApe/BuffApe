// EnvBadge and the Environment type: which environment this console is.
import { useT } from '@buffcore/i18n/react';

export type Environment = 'development' | 'preview' | 'staging' | 'production';

/** Development and previews have the builder's switches; staging and production run as people use them. */
export const builderSwitches = (env: Environment): boolean =>
  env === 'development' || env === 'preview';

/** Always visible. Production is quiet; development, previews and staging are loud. */
export function EnvBadge({ env }: { env: Environment }) {
  const t = useT();
  const prod = env === 'production';
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        minHeight: 'var(--space-6)',
        paddingInline: 'var(--space-3)',
        borderRadius: 'var(--radius-chip)',
        fontSize: 'var(--font-size-caption)',
        fontWeight: 'var(--weight-bold)',
        whiteSpace: 'nowrap',
        background: prod ? 'var(--surface-sunken)' : 'var(--attention-solid)',
        color: prod ? 'var(--text-strong)' : 'var(--attention-on-solid)',
        border: prod ? 'var(--border-width-hairline) solid var(--border-default)' : 0,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 'var(--space-2)',
          height: 'var(--space-2)',
          borderRadius: 'var(--radius-pill)',
          background: prod ? 'var(--success-solid)' : 'var(--attention-on-solid)',
        }}
      />
      {t(`admin.env.${env}`)}
    </span>
  );
}
