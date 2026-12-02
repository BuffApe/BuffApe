import { createI18n, matchLocale } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { Theme } from '@buffcore/tokens';
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { resolvePageMode } from '../../appearance.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { PageLook } from '../../prototype/PageLook.tsx';
import { workbenchCatalog } from '../catalog.ts';
import { pageMode } from '../studio/frame/layout.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { theme } from '../theme.ts';
import { StudioApp, type StudioAppProps } from './StudioApp.tsx';

export type StudioMountProps = Omit<StudioAppProps, 'dark' | 'onDark'> & {
  /** The local CLI or host's choice; absent it, the browser chooses. */
  locale?: string;
  /** A host's theme, checked before it gets here (`createUiServer({ theme })`); absent, the studio's own. */
  theme?: Theme;
};

export function StudioRoot({ locale, theme: hostTheme, ...props }: StudioMountProps) {
  const translator = useMemo(
    () =>
      createI18n({
        catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
        locale: matchLocale(locale || globalThis.navigator?.languages, ['en', 'es']),
      }),
    [locale],
  );
  const [dark, setDark] = useState(() => resolvePageMode(pageMode()) === 'dark');
  return (
    <I18nProvider translator={translator}>
      <PageLook
        theme={hostTheme ?? theme}
        mode={dark ? 'dark' : 'light'}
        locale={translator.instance.language}
      />
      <div style={{ height: '100dvh' }}>
        <StudioApp {...props} dark={dark} onDark={() => setDark((mode) => !mode)} />
      </div>
    </I18nProvider>
  );
}

/** Mounts the opt-in studio; polling stops when the caller unmounts it. */
export function mountStudio(element: Element, props: StudioMountProps): () => void {
  const root = createRoot(element);
  root.render(<StudioRoot {...props} />);
  return () => root.unmount();
}
