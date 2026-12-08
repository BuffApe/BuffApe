import { createI18n } from '@buffcore/i18n';
import { en } from './tells.en.ts';
import { es } from './tells.es.ts';
import type { Tell } from './tells.ts';

const messages = createI18n({ catalogs: [{ en, es }] });

export function hintLines(tells: Tell[]): string[] {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const t = (key: keyof typeof en, values?: Record<string, unknown>) =>
    messages.t(locale, key, values);
  const number = new Intl.NumberFormat(locale);
  const lineNumber = new Intl.NumberFormat(locale, { useGrouping: false });
  const groups = Object.values(Object.groupBy(tells, ({ kind }) => kind));
  const lines: string[] = [];
  for (const [index, group] of groups.entries()) {
    // Leave one line for each kind still to come. Counts share the final line for their kind.
    const visible = Math.min(3, group.length, 15 - lines.length - (groups.length - index - 1));
    for (const [row, { kind, file, line, family, path, base }] of group
      .slice(0, visible)
      .entries()) {
      const location = `${file}:${lineNumber.format(line)}`;
      const detail = t(`design.${kind}`, { family, path, base });
      const remaining = group.length - visible;
      const more =
        remaining && row === visible - 1
          ? t('design.moreHints', { count: number.format(remaining) })
          : '';
      lines.push(`${t('design.hint', { location, detail })}${more}`);
    }
  }
  return lines;
}
