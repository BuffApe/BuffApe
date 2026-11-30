import type { ChatRefusalReason } from '@buffcore/contracts/workbench';
import { createI18n, matchLocale } from '@buffcore/i18n';
import { en } from './stream.en.ts';
import { es } from './stream.es.ts';

const words = createI18n({ catalogs: [{ en, es }] });
export function lineLocale(): string {
  return matchLocale(
    (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || 'en')
      .replace('_', '-')
      .split('.')[0],
    words.locales,
  );
}
export const lineText = (key: string, values?: Record<string, unknown>) =>
  words.t(lineLocale(), key, values);

export function refusalText(reason: ChatRefusalReason, verb: string, value: string): string {
  const target = value.replace(/[\r\n\t]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '');
  return lineText(`chat.lines.refusal.${reason}`, {
    verb,
    target: target.length > 300 ? `${target.slice(0, 300)}…` : target,
  });
}
