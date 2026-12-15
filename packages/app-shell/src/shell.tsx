import { type SignInConfig, signInSettings } from '@buffcore/config';
import { PREVIEW_HEADER } from '@buffcore/contracts/content';
import {
  type Catalog,
  coreLanguages,
  createI18n,
  ensureIntl,
  type IntlLoaders,
  loadLanguage,
  matchLocale,
  PSEUDO_LOCALES,
} from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { ApiCallError, createClient, createTracker } from '@buffcore/sdk';
import { QueryClient, QueryClientProvider } from '@buffcore/sdk/react';
import { getLocales } from 'expo-localization';
import { type ComponentType, type ReactNode, useEffect } from 'react';
import { Platform as RN } from 'react-native';
import { shellCatalog } from './catalog.ts';
import type { Platform, Shell, WelcomeProps } from './context.ts';
import { ShellProvider } from './devices/Modes.tsx';
import { createDeviceMode, DeviceModeContext, type DevicesSettings } from './devices/mode.ts';
import { reportUncaughtErrors } from './errors.ts';
import { type AppExtension, extensionCatalogs, extensionLanguages } from './extensions.ts';
import { type Fonts, prototypeFonts } from './fonts.ts';
import { useIntlReady } from './intl-ready.ts';
import { shellLanguages } from './lang/index.ts';
import { loadsLanguage, START_WAIT_MS, waitAtMost } from './languages.ts';
import { Look, type Prefs } from './look.tsx';
import { createMaintenance, MaintenanceGate } from './notices/maintenance.tsx';
import { takePreviewToken } from './preview.tsx';
import { ReportProblemProvider } from './reports/report-problem.tsx';
import { Gate } from './shell-gate.tsx';
import { createDeviceStore, createPrefsStore, createTokenStore } from './storage.ts';
import type { Mode } from './themes.ts';

export interface AppShellConfig {
  /**
   * The API, e.g. `{ baseUrl: process.env.EXPO_PUBLIC_API_URL }`. `services`: the product's own
   * services beside it (a speech service, say) that `api.fetch` sends the same credentials to, a
   * paired device's in profile mode included; no other address gets them.
   */
  api: { baseUrl: string; services?: readonly string[]; fetch?: typeof fetch };
  /** From the product's `buffcore.config.ts`: its name, languages and sign-in settings. */
  product: { name: string; locales: readonly string[]; signIn?: SignInConfig };
  /** The app's native locale data (`intl-locales.gen.ts`). Web-only apps may omit it. */
  intlLoaders?: IntlLoaders;
  /** The product's strings (English source plus translations). */
  catalogs?: readonly Catalog[];
  /** What installed packages give the app (their `./app` entries): `extensions.gen.ts`. */
  extensions?: readonly AppExtension[];
  /**
   * Font files by the family names the theme uses, e.g.
   * `{ 'Atkinson Hyperlegible Next': require('./assets/Atkinson.ttf') }`. The shell loads them
   * (expo-font) before it shows the app, and carries on with system fonts if one fails to load.
   */
  fonts?: Fonts;
  /** The release on events and error reports. */
  release?: string;
  /**
   * The display mode the app opens in, until the person picks one in Settings; the device's when
   * absent. A saved choice always wins.
   */
  mode?: Mode;
  /** Pseudo-locales and the theme switch. Defaults to development builds. */
  dev?: boolean;
  /**
   * Devices in profile mode (the `devices` feature): the values given to the server's
   * `buffcoreModules(product, { devices })`, of which the app reads the digits. With it, a device
   * nobody is signed in to opens on welcome (sign in, or enter a code), and a device in profile
   * mode on its picker, before the product's app.
   */
  devices?: DevicesSettings;
  /**
   * The product's first screen after sign-up, in place of the shell's "Account ready": it gets the
   * person's name, and `onDone` opens the app (e.g. the playground's first note).
   */
  welcome?: ComponentType<WelcomeProps>;
  /**
   * The admin console's address. On the web the app shares the API's sign-in with the console, so
   * staff signed in there and with no member account of their own see "signed in as staff" here,
   * with a button to the console when this is given.
   */
  console?: string;
}

const retryable = (failures: number, error: unknown) =>
  !(error instanceof ApiCallError && error.status < 500) && failures < 2;

/**
 * The app shell: providers (language, data, theme and mode), sign-in, and the signed-in
 * person. Call `configureThemes(theme)` first, in the app's entry file.
 *
 * ```tsx
 * const { AppShell } = createAppShell({ api: { baseUrl }, product, catalogs, intlLoaders });
 * export default function Layout() { return <AppShell><Stack /></AppShell>; }
 * ```
 */
export function createAppShell(config: AppShellConfig) {
  const dev = config.dev ?? process.env.NODE_ENV !== 'production';
  const release = config.release ?? 'dev';
  const platform: Platform = RN.OS === 'ios' || RN.OS === 'android' ? RN.OS : 'web';
  const productLocales = config.product.locales;
  const intl = ensureIntl(productLocales, config.intlLoaders ?? {});
  const locales = dev ? [...productLocales, ...PSEUDO_LOCALES] : [...productLocales];
  const device = getLocales().map((l) => l.languageTag);
  // Opened by the admin console's embedded preview: its token, in memory only (preview.tsx).
  const previewToken = platform === 'web' ? takePreviewToken() : undefined;
  const preview = previewToken !== undefined;

  // BuffCore's, the shell's and the extensions' strings beyond English and Spanish, loaded when
  // someone reads that language: a web bundle carries none of them; on phones Metro ships the
  // files but evaluates none at start.
  const languages = [coreLanguages, shellLanguages, ...extensionLanguages(config.extensions ?? [])];
  const startLocale = matchLocale(device, productLocales);
  const translator = createI18n({
    catalogs: [
      shellCatalog,
      ...extensionCatalogs(config.extensions ?? []),
      ...(config.catalogs ?? []),
    ],
    pseudo: dev,
    locale: startLocale,
  });
  // The start language arrives before the shell shows, so it never flashes English; a download
  // that hangs shows English after `START_WAIT_MS`, and the language when it arrives.
  const startLoad = loadsLanguage(startLocale, languages)
    ? waitAtMost(loadLanguage(translator, startLocale, languages), START_WAIT_MS)
    : undefined;
  const tokens = createTokenStore(config.product.name);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: retryable } } });
  // A preview never acts as a device: it is the operator's own, in the admin console.
  const devices =
    config.devices && !preview
      ? createDeviceMode(createDeviceStore(config.product.name), queryClient, config.devices)
      : null;
  // Maintenance mode: a 503 `maintenance` on any call shows the notice (notices/maintenance.tsx).
  const maintenance = createMaintenance();
  const api = createClient({
    baseUrl: config.api.baseUrl,
    ...(config.api.services ? { services: config.api.services } : {}),
    getToken: tokens.get,
    getLocale: () => translator.instance.language,
    ...(previewToken ? { headers: { [PREVIEW_HEADER]: previewToken } } : {}),
    ...(devices ? { getDevice: devices.headers, onDeviceRefused: devices.refused } : {}),
    fetch: maintenance.watch(config.api.fetch ?? globalThis.fetch.bind(globalThis)),
  });
  const tracker = createTracker({
    client: api,
    app: { surface: 'app', version: release, platform },
    getLocale: () => translator.instance.language,
  });
  // A preview only reads: it sends no events and no error reports (the API would refuse them).
  const track = preview ? () => undefined : tracker.track;
  const prefs = createPrefsStore<Prefs>(config.product.name);

  const shell: Omit<Shell, 'mode'> = {
    api,
    track,
    async signOut() {
      // The operator's own session cookie reaches the API from a preview too: keep it signed in.
      if (preview) return;
      // In profile mode nobody is signed in here: back to the picker, the member untouched.
      if (devices?.get().record?.kind === 'grant') return devices.unpick();
      await api.auth.signOut().catch(() => undefined);
      await tokens.clear();
      await queryClient.resetQueries();
    },
    platform,
    dev,
    preview,
    locales,
    productLocales,
    signInMethods: signInSettings(config.product).methods,
    queryClient,
    tokens,
    productName: config.product.name,
    ...(config.welcome ? { welcome: config.welcome } : {}),
    switchProfile: () => devices?.unpick(),
  };

  // Error reports and `app_opened` start when the shell first shows, not when its module loads:
  // a development prototype scene (`/_scene`) loads the app but shows no shell. Never in a preview.
  let started = false;
  const onFontError = (error: Error) => {
    if (!preview) void api.reportError(platform, error, 'fonts', release);
  };

  /** `open`: a public page (a launch page, say) shows without sign-in, as soon as the fonts are ready. */
  function AppShell({ children, open }: { children: ReactNode; open?: boolean }) {
    const intlReady = useIntlReady(intl);
    const languageReady = useIntlReady(startLoad);
    useEffect(() => {
      if (!intlReady || started || preview) return;
      started = true;
      reportUncaughtErrors(api, platform, release);
      tracker.track('app_opened');
    }, [intlReady]);
    if (!intlReady || !languageReady) return null;
    return (
      <QueryClientProvider client={queryClient}>
        <I18nProvider translator={translator} languages={languages}>
          <DeviceModeContext.Provider value={devices}>
            <ShellProvider shell={shell} devices={devices}>
              <Look prefs={prefs} start={config.mode}>
                <MaintenanceGate store={maintenance}>
                  <ReportProblemProvider>
                    <Gate
                      fonts={config.fonts}
                      onFontError={onFontError}
                      open={open}
                      consoleUrl={config.console}
                    >
                      {children}
                    </Gate>
                  </ReportProblemProvider>
                </MaintenanceGate>
              </Look>
            </ShellProvider>
          </DeviceModeContext.Provider>
        </I18nProvider>
      </QueryClientProvider>
    );
  }

  return { AppShell, api, track, PrototypeFonts: prototypeFonts(config.fonts, intl) };
}
