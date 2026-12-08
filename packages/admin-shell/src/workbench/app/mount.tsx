import { coreLanguages, createI18n, loadLanguage, personLanguage } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import type { Theme } from '@buffcore/tokens';
import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { resolvePageMode } from '../../appearance.ts';
import { adminEnglish } from '../../i18n/english.ts';
import { adminLanguages } from '../../i18n/lang/index.ts';
import { PageLook } from '../../prototype/PageLook.tsx';
import { pageMode } from '../studio/frame/layout.ts';
import { studioEnglish } from '../studio/i18n/english.ts';
import { studioLanguages } from '../studio/i18n/lang/index.ts';
import { theme } from '../theme.ts';
import { StudioApp, type StudioAppProps } from './StudioApp.tsx';

export type StudioMountProps = Omit<StudioAppProps, 'dark' | 'onDark'> & {
  /** The local CLI or host's choice; absent it, the browser chooses. */
  locale?: string;
  /** A host's theme, checked before it gets here (`createUiServer({ theme })`); absent, the studio's own. */
  theme?: Theme;
};

export function StudioRoot({ locale, theme: hostTheme, ...props }: StudioMountProps) {
  // English is in the bundle; the person's language loads beside it and shows once it arrives.
  const translator = useMemo(
    () => createI18n({ catalogs: [{ en: adminEnglish }, { en: studioEnglish }] }),
    [],
  );
  // The CLI's `--lang` or the host's page language first, then the member's stored locale, then
  // the browser's: the first that is one of the nine.
  const [member, setMember] = useState<string>();
  const wanted = personLanguage(locale, member, globalThis.navigator?.languages);
  const [shown, setShown] = useState('en');
  useEffect(() => {
    void loadLanguage(translator, wanted, [coreLanguages, adminLanguages, studioLanguages]).then(
      setShown,
    );
  }, [translator, wanted]);
  const [dark, setDark] = useState(() => resolvePageMode(pageMode()) === 'dark');
  return (
    <I18nProvider translator={translator}>
      <PageLook theme={hostTheme ?? theme} mode={dark ? 'dark' : 'light'} locale={shown} />
      <div style={{ height: '100dvh' }}>
        <StudioApp
          {...props}
          dark={dark}
          onDark={() => setDark((mode) => !mode)}
          onMemberLocale={setMember}
        />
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
