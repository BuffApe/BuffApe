// The console in the workspace: the product's own console, framed live at its address, with the
// same checks as the customer app's frame (never this page's own site, never plain HTTP from HTTPS).
// The console does not answer the prototype's messages, so its journeys are followed by hand.
import { useLocale, useT } from '@buffcore/i18n/react';
import { pageMode } from '../frame/layout.ts';
import { prototypeAddress } from './prototype-bridge.ts';
import { framedAddress } from './prototype-site.ts';

export function consoleAddress(url: string | undefined, locale: string, mode: string) {
  const address = prototypeAddress(url);
  if (!address) return { status: 'stopped' as const };
  const framed = framedAddress(address);
  const blocked = [address, framed].some(
    (checked) =>
      checked.host === location.host ||
      (location.protocol === 'https:' && checked.protocol === 'http:'),
  );
  if (blocked) return { status: 'blocked' as const };
  framed.search = new URLSearchParams({ locale, mode }).toString();
  return { href: framed.href };
}

export function ConsoleFrame({ url }: { url?: string }) {
  const t = useT();
  const { locale } = useLocale();
  // The address is read once per language and look: a new one loads the console afresh.
  const shown = consoleAddress(url, locale, pageMode() ?? 'light');
  if (!shown.href)
    return (
      <p role="status" style={{ margin: 0, padding: 'var(--space-4)' }}>
        {t(`studio.workspace.console.${shown.status}`)}
      </p>
    );
  return (
    <iframe
      data-workspace-console
      title={t('studio.workspace.console.frame')}
      src={shown.href}
      sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer"
      style={{ display: 'block', inlineSize: '100%', blockSize: '100%', border: 0 }}
    />
  );
}
