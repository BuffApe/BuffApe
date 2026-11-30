// Find uses the translated rail model, never records or a second permission model.
import type { RailEntry, RailSection } from '../components/Rail.tsx';

export type FindPage = Pick<RailEntry, 'id' | 'label' | 'icon'> & { section: string };

export function findPages(
  sections: readonly RailSection[],
  query: string,
  locale: string,
): FindPage[] {
  const needle = query.trim().toLocaleLowerCase(locale);
  return sections.flatMap((section) => {
    const place = [section.group, section.title].filter(Boolean).join(' · ');
    return section.items
      .filter((item) => item.disabledReason === undefined)
      .map(({ id, label, icon }) => ({ id, label, icon, section: place }))
      .filter((page) =>
        [page.label, page.section].some((label) =>
          label.toLocaleLowerCase(locale).includes(needle),
        ),
      );
  });
}
