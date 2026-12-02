import type { T } from '@buffcore/i18n';
import type { StructurePlan } from './StructurePage.tsx';

export type StructureQuestion = 'sections' | 'main' | 'people' | 'screens';
type Row = StructurePlan['rows'][number];

const unique = (values: readonly string[]) => [...new Set(values)];

/**
 * "Your app, in plain words": each question's answer, drawn only from the structure file's rows.
 * No rows (or none that answer it) leaves the question for the chat: an empty list.
 */
export function structureAnswers(
  structure: StructurePlan | null | undefined,
  t: T,
  locale: string,
): Record<StructureQuestion, string[]> {
  const rows = structure?.rows ?? [];
  const list = (values: readonly string[]) =>
    new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(unique(values));
  const main = rows.filter((row) => row.main);
  const people = unique(rows.map((row) => row.who));
  return {
    sections: rows.length ? [list(rows.map((row) => row.section))] : [],
    main: main[0]
      ? [
          t('studio.structure.a.main', {
            sections: list(main.map((row) => row.section)),
            first: main[0].section,
          }),
        ]
      : [],
    people: people.map((who) =>
      t('studio.structure.a.people', {
        who,
        sections: list(rows.filter((row) => row.who === who).map((row) => row.section)),
      }),
    ),
    // Two rows on one section and screen (for two kinds of people) answer once.
    screens: unique(
      rows.map((row: Row) =>
        row.planned
          ? t('studio.structure.a.planned', {
              section: row.section,
              screen: row.screen,
              change: row.planned,
            })
          : t('studio.structure.a.screen', { section: row.section, screen: row.screen }),
      ),
    ),
  };
}
