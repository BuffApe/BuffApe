import { type Catalog, coreLanguages, createI18n, isRtl } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { DirectionProvider } from '@buffcore/ui';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { shellCatalog } from '../catalog.ts';
import { shellLanguages } from '../lang/index.ts';
import { useLanguageReady } from '../languages.ts';
import prototypeEn from '../locales/prototype.en.ts';
import prototypeEs from '../locales/prototype.es.json' with { type: 'json' };
import { resolveThemeMode } from '../theme-mode.ts';
import { configuredThemes, setScale, themeName } from '../themes.ts';
import { PrototypeHome } from './home-app.tsx';
import { previewData, previewSeed, prototypeJourney, studioPreview } from './home-bridge.ts';
import { askedLook } from './home-look.ts';
import type { PrototypeHomeRouteProps, PrototypeLook } from './home-types.ts';

const prototypeHomeCatalog: Catalog = { en: prototypeEn, es: prototypeEs };
const languages = [coreLanguages, shellLanguages];

export function PrototypeHomeRoute<
  Page extends { screen: Screen },
  State extends string,
  Screen extends string,
  Action,
>(props: PrototypeHomeRouteProps<Page, State, Screen, Action>) {
  const search = Platform.OS === 'web' ? globalThis.location.search : '';
  const preview = props.embedded && studioPreview(search);
  const asked = new URLSearchParams(search).get('data') ?? 'full';
  const data = previewData.find((choice) => choice === asked);
  const state = preview && data ? previewSeed(props.states, props.previewStates, data) : undefined;
  const home = {
    ...props,
    start: state ?? props.start,
    play: props.play ?? prototypeJourney(search, props.journeys),
  };
  const [look, setLook] = useState<PrototypeLook>(() => askedLook(home));
  const setLookChange = (change: Partial<PrototypeLook>) => {
    setLook((current) => ({ ...current, ...change }));
  };
  const themes = useMemo(() => configuredThemes(), []);
  const mode = resolveThemeMode(look.mode, themes.product.modes);
  const name = themeName(themes.product.key, mode);
  // Before the first paint, so a screenshot never catches the wrong look.
  useLayoutEffect(() => {
    if (UnistylesRuntime.themeName !== name) UnistylesRuntime.setTheme(name);
  }, [name]);
  useLayoutEffect(() => setScale(look.scale), [look.scale]);
  // The look is in the URL, so a reload or a shared link keeps it (a journey's Spanish too).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const url = new URL(globalThis.location.href);
    url.searchParams.set('mode', look.mode);
    url.searchParams.set('locale', look.locale);
    url.searchParams.set('scale', String(look.scale));
    globalThis.history.replaceState(null, '', url);
  }, [look.mode, look.locale, look.scale]);
  const dir = isRtl(look.locale) ? 'rtl' : 'ltr';
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    document.documentElement.lang = look.locale;
    document.documentElement.dir = dir;
  }, [look.locale, dir]);
  const catalogs = useMemo<readonly Catalog[]>(
    () => [shellCatalog, prototypeHomeCatalog, ...props.catalogs],
    [props.catalogs],
  );
  const translator = useMemo(
    () => createI18n({ catalogs, pseudo: true, locale: look.locale }),
    [catalogs, look.locale],
  );
  // A language loaded on demand arrives before the page shows, so it never flashes English.
  const languageReady = useLanguageReady(translator, look.locale, languages);
  if (!languageReady) return null;
  return (
    <I18nProvider translator={translator}>
      <DirectionProvider dir={dir}>
        <PrototypeHome {...home} look={look} onLook={setLookChange} />
      </DirectionProvider>
    </I18nProvider>
  );
}
