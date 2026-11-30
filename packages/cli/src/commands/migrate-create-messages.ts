import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './migrate-create.en.ts';
import { es } from './migrate-create.es.ts';

type Key = keyof typeof en;
const messages = createI18n({ catalogs: [{ en, es }] });
export const migrationLocale = () =>
  matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    messages.locales,
  ) === 'es'
    ? 'es'
    : 'en';

export const migrationT = (key: Key, values?: Record<string, string>, locale = migrationLocale()) =>
  messages.t(locale, key, values);

export class MigrationCreateError extends Error {
  readonly key: Key;

  constructor(key: Key) {
    super(migrationT(key));
    this.key = key;
  }
}

export function databaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code ?? '';
  return (
    [
      'ECONNREFUSED',
      'ENETUNREACH',
      'EHOSTUNREACH',
      'ENOTFOUND',
      'EAI_AGAIN',
      'ETIMEDOUT',
      '57P03',
    ].includes(code) ||
    error.message === 'Connection terminated due to connection timeout' ||
    databaseUnavailable(error.cause)
  );
}
