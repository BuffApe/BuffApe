// The console while any kill switch is off: a banner above every screen that names them, with a
// way to Kill switches. The shell wraps each screen in it; a scene wraps one view.
import type { SwitchRow } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { useFormat } from '../../hooks.ts';

export interface SwitchesOffProps {
  /** The switches that are off; none, and the screen shows as it is. */
  off: readonly Pick<SwitchRow, 'key'>[];
  /** Opens Kill switches; absent on Kill switches itself. */
  onOpen?: () => void;
  /** The screen. */
  children: ReactNode;
}

export function SwitchesOff({ off, onOpen, children }: SwitchesOffProps) {
  const t = useT();
  const f = useFormat();
  if (off.length === 0) return children;
  const count = off.length;
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto minmax(0,1fr)', height: '100%' }}>
      {/* As wide as the page under it (Page's content box). */}
      <div
        style={{
          padding: 'var(--space-4) var(--space-6) 0',
          maxWidth: 'calc(var(--width-wide) + var(--width-rail))',
        }}
      >
        <Banner
          tone="attention"
          icon="power"
          title={t('admin.switches.banner.title', { count })}
          {...(onOpen
            ? {
                action: (
                  <Button size="sm" variant="secondary" icon="sliders-horizontal" onClick={onOpen}>
                    {t('admin.switches.banner.open')}
                  </Button>
                ),
              }
            : {})}
        >
          {t('admin.switches.banner.body', { count, keys: f.list(off.map((s) => s.key)) })}
          {off.some((s) => s.key === 'apps') && ` ${t('admin.switches.banner.apps')}`}
        </Banner>
      </div>
      <div style={{ minHeight: 0 }}>{children}</div>
    </div>
  );
}
