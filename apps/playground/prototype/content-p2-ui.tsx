// Draft P2's small shared parts: owner text, type styles from the product's tokens, key caps,
// links drawn as buttons, and a language's own name. Public pages use the product's theme only.
import { useLocale } from '@buffcore/i18n/react';
import type { CSSProperties, ReactNode } from 'react';

/** What a product's owner wrote: shown as written, never translated. */
export function Data({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <span translate="no" style={style}>
      {children}
    </span>
  );
}

export const reset: CSSProperties = { margin: 0, padding: 0 };

export const titleText: CSSProperties = {
  ...reset,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-heading-1)',
  lineHeight: 'var(--line-height-heading-1)',
  fontWeight: 'var(--weight-heading)',
  letterSpacing: 'var(--tracking-tight)',
  color: 'var(--text-strong)',
};

export const headingText: CSSProperties = {
  ...reset,
  fontFamily: 'var(--font-display)',
  fontSize: 'var(--font-size-heading-3)',
  lineHeight: 'var(--line-height-heading-3)',
  fontWeight: 'var(--weight-heading)',
  color: 'var(--text-strong)',
};

export const strongText: CSSProperties = {
  ...reset,
  fontSize: 'var(--font-size-body)',
  lineHeight: 'var(--line-height-body)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-strong)',
};

export const readText: CSSProperties = {
  ...reset,
  fontFamily: 'var(--font-body)',
  fontSize: 'var(--font-size-body-lg)',
  lineHeight: 'var(--line-height-body-lg)',
  color: 'var(--text-body)',
};

export const smallText: CSSProperties = {
  ...reset,
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-body)',
};

export const mutedText: CSSProperties = {
  ...reset,
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-muted)',
};

export const labelText: CSSProperties = {
  ...reset,
  fontSize: 'var(--font-size-label)',
  lineHeight: 'var(--line-height-label)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-muted)',
};

export const codeText: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-strong)',
};

export const hairline = 'var(--border-width-hairline) solid var(--border-hairline)';

/** A box the same height as a control, a tap target on a phone. */
export const control = (phone?: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-2)',
  minBlockSize: phone ? 'var(--target)' : 'var(--control-md)',
  minInlineSize: phone ? 'var(--target)' : undefined,
  paddingInline: 'var(--space-3)',
  borderRadius: 'var(--radius-control)',
  font: 'inherit',
  fontSize: 'var(--font-size-body-sm)',
  fontWeight: 'var(--weight-medium)',
  color: 'var(--text-body)',
  background: 'transparent',
  border: 'var(--border-width-control) solid transparent',
  textDecoration: 'none',
  cursor: 'pointer',
});

export const buttonLook = {
  primary: {
    background: 'var(--brand-solid)',
    color: 'var(--brand-on-solid)',
    fontWeight: 'var(--weight-semibold)',
  },
  secondary: {
    background: 'var(--surface-panel)',
    color: 'var(--text-strong)',
    borderColor: 'var(--border-control)',
  },
  quiet: {},
} satisfies Record<string, CSSProperties>;

/** A link drawn as a button (pages work without JavaScript, so actions are links). */
export function LinkButton({
  children,
  look = 'secondary',
  phone,
  label,
  style,
}: {
  children: ReactNode;
  look?: keyof typeof buttonLook;
  phone?: boolean;
  label?: string;
  style?: CSSProperties;
}) {
  return (
    <a href="#top" aria-label={label} style={{ ...control(phone), ...buttonLook[look], ...style }}>
      {children}
    </a>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd
      style={{
        fontFamily: 'var(--font-mono)',
        fontSize: 'var(--font-size-caption)',
        lineHeight: 'var(--line-height-caption)',
        color: 'var(--text-muted)',
        background: 'var(--surface-sunken)',
        border: hairline,
        borderRadius: 'var(--radius-xs)',
        paddingInline: 'var(--space-1)',
      }}
    >
      {children}
    </kbd>
  );
}

/** A language in its own name ("Español"), as its readers look for it. */
export function ownName(l: string) {
  const n = new Intl.DisplayNames([l], { type: 'language' }).of(l) ?? l;
  return n.charAt(0).toLocaleUpperCase(l) + n.slice(1);
}

/** A date as the reader's language writes it. */
export function useDay() {
  const { locale } = useLocale();
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  return (iso: string) => day.format(new Date(iso));
}
