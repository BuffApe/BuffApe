import {
  type Catalog,
  CJK_PSEUDO_LOCALE,
  CONSOLE_LANGUAGES,
  coreLanguages,
  createI18n,
  isRtl,
  loadLanguage,
  matchLocale,
  PSEUDO_LOCALES,
  type T,
} from '@buffcore/i18n';
import { I18nProvider, useLocale } from '@buffcore/i18n/react';
import { ApiCallError, createClient } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { type Theme, themes, toCss } from '@buffcore/tokens';
import { QueryCache } from '@tanstack/react-query';
import {
  type ComponentType,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import {
  type ContentKindView,
  type InboxKindView,
  type Mode,
  type OverviewPanel,
  type PeopleTabs,
  type Prefs,
  PrefsContext,
  type ProductInfo,
  railStartsCollapsed,
  stored,
} from './admin-context.ts';
import { PageModeContext, resolvePageMode } from './appearance.ts';
import { BASE_CSS } from './base-css.ts';
import { builderSwitches, type Environment } from './components/EnvBadge.tsx';
import { coreSections, overviewSection } from './core-sections.ts';
import { designFontCss } from './design-fonts.ts';
import { type AdminExtension, inRailOrder, withExtensions } from './extensions.ts';
import { adminEnglish } from './i18n/english.ts';
import { adminLanguages } from './i18n/lang/index.ts';
import { type AdminSection, placeScreens } from './registry.ts';
import type { ApprovalEvidenceProps } from './screens/approvals/types.ts';
import { SessionGate } from './session.tsx';
import { useMemberLanguage } from './shell/member-language.ts';
import { PHONE_BELOW, useNarrow } from './use-narrow.ts';

export interface AdminOptions {
  /** The API's base URL, e.g. http://localhost:4300. */
  apiUrl: string;
  /** The product's `buffcore.config.ts`. */
  product: ProductInfo;
  /** The product's theme; Neutral when none. */
  theme?: Theme;
  /** The product's rail sections, shown before BuffCore's. Labels are translation keys. */
  sections?: readonly AdminSection[];
  /**
   * What installed packages give the console (their `./admin` entries): sections after the
   * product's, and their strings. `ape add` writes the list, `extensions.gen.ts`.
   */
  extensions?: readonly AdminExtension[];
  /** Open on this product section or extension's first section; Overview when it has no screens. */
  home?: string;
  /** The product's strings (rail labels, role names as `admin.roles.<role>`, its screens). */
  catalogs?: readonly Catalog[];
  /** Where the product's app runs (e.g. http://localhost:4302), for the embedded preview. */
  appUrl?: string;
  /** How to show each content kind the product's modules declare, by kind. */
  contentKinds?: Readonly<Record<string, ContentKindView>>;
  /** The product's tabs on the People screens: an account's, and a profile's. */
  people?: PeopleTabs;
  /** How to show the inbox kinds the product's modules open, by kind (e.g. `flag`: its `Panel`). */
  inboxKinds?: Readonly<Record<string, InboxKindView>>;
  /** Evidence for an authorized opened approval, by action key. */
  approvalEvidence?: Readonly<Record<string, ComponentType<ApprovalEvidenceProps>>>;
  /** The product's panels on the Overview, after BuffCore's. */
  overview?: readonly OverviewPanel[];
  /** Development and previews are loud; production is quiet and has no builder switches. */
  environment?: Environment;
  /**
   * The display mode the console opens in, until the operator picks one; the device's when absent.
   * A saved choice always wins.
   */
  mode?: Mode;
  /** This build of the console, reported with its errors. */
  release?: string;
  /** For tests. */
  fetch?: typeof fetch;
}

/** Base styles every console page needs; colours, type and sizes come from the theme. */
const MODES: readonly Mode[] = ['system', 'light', 'dark', 'contrast'];

/** The chosen home leads the rail; Overview remains reachable at `/overview`. */
function homeScreens(options: AdminOptions, t: T) {
  const section = options.home ? options.sections?.find((s) => s.key === options.home) : undefined;
  const extension = options.home
    ? options.extensions?.find((e) => e.key === options.home)
    : undefined;
  if (section && extension) throw new Error(t('admin.home.ambiguous', { key: options.home }));
  const { sections } = withExtensions(options.sections ?? [], options.extensions ?? []);
  const screens = placeScreens(
    inRailOrder([overviewSection, ...sections], coreSections(options.product)),
  );
  const first = section ?? extension?.sections?.[0];
  if (!first?.items.length) return screens;
  return [
    ...screens.filter((s) => s.section === first),
    ...screens
      .filter((s) => s.section !== first)
      .map((s) => (s.id === 'overview.overview' ? { ...s, path: '/overview' as const } : s)),
  ];
}

/**
 * The admin console: `createAdmin({ apiUrl, product, theme, sections, catalogs })` returns the
 * root component. It brings the providers, the theme and the operator's mode, sign-in with
 * two-step, the frame and rail, BuffCore's screens and the product's.
 */
export function createAdmin(options: AdminOptions): () => ReactElement {
  const { apiUrl, product, environment = 'development', release } = options;
  const dev = builderSwitches(environment);
  const productTheme = options.theme ?? themes.neutral;
  const themeChoices = [themes.neutral, themes.soft, productTheme].filter(
    (th, i, all) => all.findIndex((x) => x.key === th.key) === i,
  );
  // A person reads the console in any of its languages: the one they chose, else their browser's.
  // `en-XC` is chosen by saving it (and by the scenes), not offered in the switches' list.
  const pseudo = dev ? PSEUDO_LOCALES : [];
  const locales = [...new Set([...CONSOLE_LANGUAGES, ...(dev ? product.locales : []), ...pseudo])];
  const choosable = dev ? [...locales, CJK_PSEUDO_LOCALE] : locales;
  const savedLocale = stored.get('locale');
  const initialLocale =
    savedLocale && choosable.includes(savedLocale)
      ? savedLocale
      : matchLocale(globalThis.navigator?.languages, CONSOLE_LANGUAGES);

  const extras = {
    contentKinds: options.contentKinds ?? {},
    people: {
      accountTabs: options.people?.accountTabs ?? [],
      profileTabs: options.people?.profileTabs ?? [],
    },
    inboxKinds: options.inboxKinds ?? {},
    approvalEvidence: options.approvalEvidence ?? {},
    overview: options.overview ?? [],
    ...(options.appUrl ? { appUrl: options.appUrl } : {}),
  };
  // The extensions' strings; `homeScreens` checks them against the product's sections.
  const extended = withExtensions([], options.extensions ?? []);
  const translator = createI18n({
    catalogs: [{ en: adminEnglish }, ...extended.catalogs, ...(options.catalogs ?? [])],
    pseudo: dev,
    // English until the chosen language arrives: never a key on the first paint.
    locale: 'en',
  });
  const showLanguage = (locale: string) =>
    loadLanguage(translator, locale, [coreLanguages, adminLanguages, ...extended.languages]);
  const screens = homeScreens(options, translator.forLocale(initialLocale));
  const screenAt = (path: string) => screens.find((s) => s.path === path)?.id;
  const api = createClient({
    baseUrl: apiUrl,
    getLocale: () => translator.instance.language,
    getScreen: () => screenAt(globalThis.location?.pathname ?? ''),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  const meKey = ['GET', '/v1/me'];
  const queryClient: QueryClient = new QueryClient({
    // A session that ends (at the product's length for operators) or loses two-step sign-in
    // goes back to the gate.
    queryCache: new QueryCache({
      onError: (error, query) => {
        const ended =
          error instanceof ApiCallError &&
          (error.status === 401 || error.code === 'two_factor_required');
        if (ended && query.queryKey[1] !== meKey[1])
          void queryClient.invalidateQueries({ queryKey: meKey });
      },
    }),
    defaultOptions: {
      queries: {
        // Sensitive reads are audited: never refetch them behind the operator's back.
        refetchOnWindowFocus: false,
        staleTime: 30_000,
        retry: (count, error) =>
          !(error instanceof ApiCallError && error.status < 500) && count < 2,
      },
    },
  });

  /** `lang` and `dir` on <html> follow the language; `data-mode` follows the operator's mode. */
  function DocumentAttributes({ mode }: { mode: string }) {
    const { locale } = useLocale();
    useEffect(() => {
      const html = document.documentElement;
      html.lang = locale;
      html.dir = isRtl(locale) ? 'rtl' : 'ltr';
    }, [locale]);
    useLayoutEffect(() => {
      document.documentElement.dataset.mode = mode;
    }, [mode]);
    return null;
  }

  return function Admin() {
    const [mode, setModeState] = useState<Mode>(() => {
      const saved = stored.get('mode') as Mode | null;
      return saved && MODES.includes(saved) ? saved : (options.mode ?? 'system');
    });
    const activeMode = resolvePageMode(mode);
    const [themeKey, setThemeKey] = useState(() => {
      const saved = stored.get('theme');
      return dev && saved && themeChoices.some((th) => th.key === saved) ? saved : productTheme.key;
    });
    const [locale, setLocaleState] = useState(initialLocale);
    useEffect(() => void showLanguage(initialLocale), []);
    const showMember = useCallback((next: string) => {
      setLocaleState(next);
      void showLanguage(next);
    }, []);
    useMemberLanguage(queryClient, meKey, showMember);
    const narrow = useNarrow(PHONE_BELOW);
    const [railCollapsed, setRail] = useState(() =>
      railStartsCollapsed(stored.get('rail'), narrow),
    );
    const theme = themeChoices.find((th) => th.key === themeKey) ?? productTheme;
    const css = useMemo(() => toCss(theme) + BASE_CSS + designFontCss(theme), [theme]);

    // Uncaught errors and unhandled rejections go to the errors module.
    useEffect(() => {
      const where = () => screenAt(location.pathname) ?? location.pathname;
      const onError = (e: ErrorEvent) =>
        void api.reportError('admin', e.error ?? e.message, where(), release);
      const onRejection = (e: PromiseRejectionEvent) =>
        void api.reportError('admin', e.reason, where(), release);
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
      return () => {
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
      };
    }, []);

    const prefs: Prefs = {
      mode,
      setMode: (next) => {
        stored.set('mode', next);
        setModeState(next);
      },
      locale,
      setLocale: (next) => {
        stored.set('locale', next);
        setLocaleState(next);
        void showLanguage(next);
      },
      locales,
      theme,
      setTheme: (key) => {
        stored.set('theme', key);
        setThemeKey(key);
      },
      themes: themeChoices,
      railCollapsed,
      setRailCollapsed: (collapsed) => {
        stored.set('rail', collapsed ? 'collapsed' : 'open');
        setRail(collapsed);
      },
    };

    return (
      <QueryClientProvider client={queryClient}>
        <I18nProvider translator={translator}>
          <PageModeContext.Provider value={activeMode}>
            <style>{css}</style>
            <DocumentAttributes mode={activeMode} />
            <PrefsContext.Provider value={prefs}>
              <SessionGate
                api={api}
                product={product}
                environment={environment}
                release={release}
                screens={screens}
                extras={extras}
              />
            </PrefsContext.Provider>
          </PageModeContext.Provider>
        </I18nProvider>
      </QueryClientProvider>
    );
  };
}
