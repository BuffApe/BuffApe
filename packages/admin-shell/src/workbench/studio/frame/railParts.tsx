// What the rail's rows share: a row, a step's pip and a section's heading.
import {
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  useState,
} from 'react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { captionText } from '../../../components/styles.ts';

export const eyebrow: CSSProperties = {
  ...captionText,
  fontFamily: 'var(--font-mono)',
  textTransform: 'uppercase',
  letterSpacing: 'var(--tracking-caps)',
  padding: 'var(--space-2) var(--space-3) var(--space-1)',
};

/** A row of the rail, 40 px: the current row on the selected surface in strong words, the rest quiet. */
const tipStyle: CSSProperties = {
  ...captionText,
  position: 'fixed',
  zIndex: 40,
  transform: 'translateY(-50%)',
  padding: 'var(--space-1) var(--space-2)',
  borderRadius: 'var(--radius-control)',
  background: 'var(--text-strong)',
  color: 'var(--text-inverse)',
  boxShadow: 'var(--shadow-overlay)',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
};

/** A folded rail's row says its name beside it on hover and on focus; Escape puts it away. */
function useTip(on: boolean) {
  const [tip, setTip] = useState<{ top: number; start: number }>();
  if (!on) return { tip: undefined, events: {} };
  const show = (event: MouseEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const gap = 8;
    const start = rtl ? globalThis.innerWidth - box.left + gap : box.right + gap;
    setTip({ top: box.top + box.height / 2, start });
  };
  const hide = () => setTip(undefined);
  return {
    tip,
    events: {
      onMouseEnter: show,
      onFocus: show,
      onMouseLeave: hide,
      onBlur: hide,
      onKeyDown: (event: { key: string }) => {
        if (event.key === 'Escape') hide();
      },
    },
  };
}

export function Row({
  on,
  collapsed,
  label,
  title,
  onClick,
  describedBy,
  current = 'page',
  expanded,
  children,
}: {
  on: boolean;
  collapsed: boolean;
  label: string;
  title?: string;
  onClick?: () => void;
  describedBy?: string;
  current?: 'page' | 'step';
  /** For a row that opens or closes something: whether it is open. */
  expanded?: boolean;
  children: ReactNode;
}) {
  const { tip, events } = useTip(collapsed);
  return (
    <>
      <RowButton
        {...events}
        on={on}
        collapsed={collapsed}
        label={label}
        title={title}
        onClick={onClick}
        describedBy={describedBy}
        current={current}
        expanded={expanded}
      >
        {children}
      </RowButton>
      {tip && (
        <span
          aria-hidden="true"
          data-rail-tip=""
          style={{ ...tipStyle, insetBlockStart: tip.top, insetInlineStart: tip.start }}
        >
          {label}
        </span>
      )}
    </>
  );
}

function RowButton({
  on,
  collapsed,
  label,
  title,
  onClick,
  describedBy,
  current,
  expanded,
  children,
  ...events
}: {
  on: boolean;
  collapsed: boolean;
  label: string;
  title?: string;
  onClick?: () => void;
  describedBy?: string;
  current: 'page' | 'step';
  expanded?: boolean;
  children: ReactNode;
} & ReturnType<typeof useTip>['events']) {
  return (
    <Button
      {...events}
      disabled={!onClick}
      variant="ghost"
      aria-current={on ? current : undefined}
      aria-label={label}
      aria-describedby={describedBy}
      aria-expanded={expanded}
      title={title}
      onClick={onClick}
      style={{
        width: '100%',
        minBlockSize: describedBy
          ? 'var(--control-lg)'
          : 'calc(var(--control-sm) + var(--space-1))',
        justifyContent: collapsed ? 'center' : 'flex-start',
        textAlign: 'start',
        gap: 'var(--space-3)',
        paddingInline: collapsed ? 0 : 'var(--space-3)',
        paddingBlock: 'var(--space-2)',
        fontWeight: 'var(--weight-regular)',
        color: on ? 'var(--text-strong)' : 'var(--text-body)',
        ...(on && { background: 'var(--surface-selected)' }),
      }}
    >
      {children}
    </Button>
  );
}

export function Pip({ n, done, now }: { n: number; done: boolean; now: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{
        flex: 'none',
        width: 'calc(var(--space-6) + var(--space-1))',
        height: 'calc(var(--space-6) + var(--space-1))',
        borderRadius: 'var(--radius-pill)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'var(--font-mono)',
        fontSize: 'var(--font-size-label)',
        fontWeight: now ? 'var(--weight-semibold)' : 'var(--weight-regular)',
        background: now ? 'var(--brand-solid)' : done ? 'var(--surface-selected)' : 'transparent',
        color: now ? 'var(--brand-on-solid)' : done ? 'var(--text-strong)' : 'var(--text-muted)',
        border: `var(--border-width-hairline) solid ${now || done ? 'transparent' : 'var(--border-strong)'}`,
      }}
    >
      {done ? <Icon name="check" size="var(--icon-sm)" /> : n}
    </span>
  );
}
