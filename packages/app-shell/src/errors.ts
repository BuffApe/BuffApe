import type { Client } from '@buffcore/sdk';

type Source = 'web' | 'ios' | 'android';

interface ErrorUtilsGlobal {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/**
 * Send uncaught errors to the API's `errors` module (BuffCore's own error tracking). On the web:
 * window errors and unhandled promise rejections; on native: React Native's global handler,
 * which still runs afterwards (the red screen in development, the crash in production).
 */
export function reportUncaughtErrors(api: Client, source: Source, release: string): void {
  const report = (error: unknown, where: string) =>
    void api.reportError(source, error, where, release);
  if (source === 'web') {
    if (typeof window === 'undefined') return;
    window.addEventListener('error', (event) =>
      report(event.error ?? event.message, 'window.onerror'),
    );
    window.addEventListener('unhandledrejection', (event) =>
      report(event.reason, 'unhandledrejection'),
    );
    return;
  }
  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsGlobal }).ErrorUtils;
  if (!errorUtils) return;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    report(error, isFatal ? 'fatal' : 'uncaught');
    previous(error, isFatal);
  });
}
