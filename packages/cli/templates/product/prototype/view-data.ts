import type { Option } from '@buffcore/ui';
import { creditCents, type Page } from './store.ts';

/** Live and saved screens read the same lists and balance. */
export function activityData(page: Page) {
  const entries = Object.values(page.entries);
  return {
    people: Object.values(page.people),
    messages: Object.values(page.messages).map(({ id, personId }) => ({
      id,
      name: page.people[personId]?.name ?? '',
    })),
    entries,
    balanceCents: entries.reduce((sum, entry) => sum + entry.amountCents, 0),
    creditCents,
  };
}

/** The product's languages, as Settings lists them: each in its own words. */
export function languages(locales: readonly string[]): Option[] {
  return locales.map((code) => {
    let label = code;
    try {
      const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
      label = name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
    } catch {}
    return { id: code, label };
  });
}
