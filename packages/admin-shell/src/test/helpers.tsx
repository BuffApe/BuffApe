// Test helpers: render inside the console's translator, and a fake API.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { adminCatalog } from '../i18n/index.ts';

export function renderIn(ui: ReactElement, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog], pseudo: true, locale });
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

type Reply = { status?: number; body?: unknown };
export type Handlers = Record<string, (body: unknown, headers: Record<string, string>) => Reply>;

/** A fetch that answers `METHOD /path` from handlers, and records every call. */
export function fakeFetch(handlers: Handlers) {
  const calls: { key: string; body: unknown; headers: Record<string, string> }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ key, body, headers });
    const handler = handlers[key];
    const reply = handler
      ? handler(body, headers)
      : { status: 404, body: { code: 'not_found', messageKey: 'core.errors.notFound' } };
    return new Response(reply.body === undefined ? '' : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
    });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

export const owner = {
  user: {
    id: '01928c6e-0000-7000-8000-000000000001',
    name: 'Olivia Owner',
    email: 'owner@example.test',
    emailVerified: true,
    locale: 'en',
    twoFactorEnabled: true,
  },
  operator: { roles: ['owner'], needsTwoFactor: false },
  accounts: [],
};

export const product = {
  name: 'playground',
  buffcore: '0.1.0',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [] as string[],
};

/**
 * Any interface text a person reads in this element: text nodes and the labels screen readers
 * read. Text marked `translate="no"` (payloads, references) is data, as the snapshot treats it.
 */
export function readableText(root: Element): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('style, script, [translate="no"]')) continue;
    const text = node.textContent?.trim();
    if (text) out.push(text);
  }
  for (const el of root.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
    for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
      const value = el.getAttribute(attr)?.trim();
      if (value) out.push(value);
    }
  }
  return out;
}

/**
 * Strings with plain English letters left after removing known data: hard-coded copy.
 * Under `en-XA` every catalog string is accented, so plain ASCII words mean a string skipped `t()`.
 */
export function plainEnglish(root: Element, data: readonly string[] = []): string[] {
  return readableText(root).filter((text) => {
    let rest = text;
    for (const d of data) rest = rest.split(d).join('');
    return /[A-Za-z]{2,}/.test(rest);
  });
}
