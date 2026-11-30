import { createContext, useContext, useEffect, useState } from 'react';

let defaultMode: 'light' | 'dark' | undefined;

/** Called by the page provider when it chooses the mode written to <html>. */
export function resolvePageMode(mode?: string): string {
  if (mode && mode !== 'system') return mode;
  defaultMode ??= globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
  return defaultMode;
}

const isDark = () => globalThis.document?.documentElement.dataset.mode === 'dark';
export const PageModeContext = createContext<string | undefined>(undefined);

/** The active mode published by the provider. */
export function usePageDarkMode(): boolean {
  const mode = useContext(PageModeContext);
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    if (mode !== undefined) return;
    setDark(isDark());
    const watch = new MutationObserver(() => setDark(isDark()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
    return () => watch.disconnect();
  }, [mode]);
  return mode === undefined ? dark : mode === 'dark';
}
