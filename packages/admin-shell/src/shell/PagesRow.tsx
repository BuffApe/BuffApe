// The operator menu's pages line: safety pages on this device, for an Owner (BC-D16).
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import { Button } from '../components/Button.tsx';
import { Icon } from '../components/Icon.tsx';
import { captionText } from '../components/styles.ts';
import { toneVars } from '../components/tone.ts';
import type { Pages } from '../push/usePages.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 } as const;

/** Where pages come now, and for an Owner who can get them here, "Get pages on this device". */
export function PagesRow({ pages }: { pages: Pages }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { state, sync } = pages;
  // Each time the menu opens: notifications may have been allowed in the browser's settings since.
  useEffect(() => void sync(), [sync]);
  if (state === 'on')
    return (
      <p style={{ ...caption, display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
        <Icon
          name="circle-check"
          size="var(--icon-sm)"
          style={{ color: toneVars('success').ink }}
        />
        {t('admin.menu.pages.on')}
      </p>
    );
  if (state !== 'off')
    return (
      <p style={caption}>
        {t(state === 'blocked' ? 'admin.menu.pages.blocked' : 'admin.menu.pages.email')}
      </p>
    );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
      <Button
        variant="secondary"
        icon="bell"
        fullWidth
        loading={busy}
        onClick={() => {
          setBusy(true);
          void pages.turnOn().finally(() => setBusy(false));
        }}
      >
        {t('admin.menu.pages.turnOn')}
      </Button>
      <p style={caption}>{t('admin.menu.pages.off')}</p>
    </div>
  );
}
