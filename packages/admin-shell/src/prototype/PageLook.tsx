// The look of a prototype page: the theme's CSS and fonts, and the mode and the language on <html>.
import { isRtl } from '@buffcore/i18n';
import { type Theme, toCss } from '@buffcore/tokens';
import { type ReactNode, useLayoutEffect, useMemo } from 'react';
import { PageModeContext, resolvePageMode } from '../appearance.ts';
import { BASE_CSS } from '../base-css.ts';
import { designFontCss } from '../design-fonts.ts';

/** Without a mode the device's light or dark setting applies. Set before the first paint. */
export function PageLook({
  theme,
  mode,
  locale,
  children,
}: {
  theme: Theme;
  mode?: string;
  locale: string;
  children?: ReactNode;
}) {
  const css = useMemo(() => toCss(theme) + BASE_CSS + designFontCss(theme), [theme]);
  const activeMode = resolvePageMode(mode);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.lang = locale;
    html.dir = isRtl(locale) ? 'rtl' : 'ltr';
    html.dataset.mode = activeMode;
  }, [locale, activeMode]);
  return (
    <PageModeContext.Provider value={activeMode}>
      <style>{css}</style>
      {children}
    </PageModeContext.Provider>
  );
}
