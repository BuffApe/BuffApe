import { useLocale } from '@buffcore/i18n/react';
import { DirectionProvider } from '@buffcore/ui';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { I18nManager } from 'react-native';
import { StatusBarStyle, UnistylesRuntime } from 'react-native-unistyles';
import { type Display, DisplayContext, useShell } from './context.ts';
import type { createPrefsStore } from './storage.ts';
import { resolveThemeMode } from './theme-mode.ts';
import { configuredThemes, type Mode, themeName } from './themes.ts';

/** The display choices kept on the device. */
export interface Prefs {
  mode: Mode;
  theme: string;
}

/** Theme, mode and reading direction. Modes switch at runtime through Unistyles. */
export function Look({
  prefs,
  start = 'system',
  children,
}: {
  prefs: ReturnType<typeof createPrefsStore<Prefs>>;
  /** The mode before the person picks one: the product's choice, else the device's. */
  start?: Mode;
  children: ReactNode;
}) {
  const { platform } = useShell();
  const { product, choices } = configuredThemes();
  const [saved, setSaved] = useState<Prefs>();
  const [themeReady, setThemeReady] = useState(false);
  const state = saved ?? { mode: start, theme: product.key };
  const { locale, dir } = useLocale();

  useEffect(() => {
    let current = true;
    void prefs.load().then(({ mode, theme }) => {
      if (!current) return;
      setSaved({
        mode: mode ?? start,
        theme: choices.find((choice) => choice.key === theme)?.key ?? product.key,
      });
    });
    return () => {
      current = false;
    };
  }, [prefs, choices, product.key, start]);

  const available = choices.find((c) => c.key === state.theme)?.modes ?? [
    'light',
    'dark',
    'contrast',
  ];
  const mode = saved && resolveThemeMode(saved.mode, available);
  useLayoutEffect(() => {
    if (mode === undefined) return;
    const name = themeName(state.theme, mode);
    if (UnistylesRuntime.themeName !== name) UnistylesRuntime.setTheme(name);
    // Native: light status bar text on a dark mode, dark text otherwise.
    if (platform !== 'web') {
      UnistylesRuntime.statusBar.setStyle(
        mode === 'dark' ? StatusBarStyle.Light : StatusBarStyle.Dark,
      );
    }
    // Mount the content after the runtime has the chosen theme, including on the first commit.
    setThemeReady(true);
  }, [state.theme, mode, platform]);

  useEffect(() => {
    if (platform === 'web') {
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    } else if (I18nManager.isRTL !== (dir === 'rtl')) {
      // React Native mirrors layouts only from the next launch; Settings says so.
      I18nManager.allowRTL(true);
      I18nManager.forceRTL(dir === 'rtl');
    }
  }, [platform, locale, dir]);

  const display = useMemo<Display>(() => {
    const update = (next: Prefs) => {
      setSaved(next);
      void prefs.save(next);
    };
    return {
      mode: state.mode,
      setMode: (m) => update({ ...state, mode: m }),
      modes: available,
      theme: state.theme,
      setTheme: (key) => update({ ...state, theme: key }),
      themes: choices,
    };
  }, [state, choices, prefs, available]);

  return themeReady ? (
    <DisplayContext.Provider value={display}>
      <DirectionProvider dir={dir}>{children}</DirectionProvider>
    </DisplayContext.Provider>
  ) : null;
}
