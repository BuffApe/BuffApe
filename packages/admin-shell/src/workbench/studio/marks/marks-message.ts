// The one message every mark goes in (commentMessage, for many marks): each mark's number, what it
// is, where it is and its note, then anything else the person said. The pictures go beside it.
import type { T } from '@buffcore/i18n';
import type { Mark, MarkSheet } from './marks.ts';

/** What a mark is, for people: "Comment on Price", "Area", "Drawing". */
export function markWhat(mark: Mark, t: T) {
  if (mark.kind === 'comment')
    return t('studio.marks.mark.comment', { part: mark.part ?? t('studio.marks.mark.spot') });
  return t(mark.kind === 'area' ? 'studio.marks.mark.area' : 'studio.marks.mark.draw');
}

/** Where a mark is, for people: "Plant detail · Desktop". */
export function markWhere(mark: Mark, t: T) {
  return t('studio.marks.mark.where', {
    screen: mark.place.screen,
    device: t(`studio.loop.proto.device.${mark.place.device}`),
  });
}

/** The marked screens, one picture each: a mark's screen and device, in the marks' order. */
export function markedScreens(list: readonly Mark[]) {
  const screens = new Map<string, Mark[]>();
  for (const mark of list) {
    const key = JSON.stringify([mark.place, mark.view, mark.scroll]);
    screens.set(key, [...(screens.get(key) ?? []), mark]);
  }
  return [...screens.values()];
}

function box(mark: Mark): Mark['box'] {
  if (mark.box) return mark.box;
  const points = mark.points ?? [];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  if (!xs.length) return;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** A mark's box in page terms: on the screen, plus how far the page and its scroller were scrolled. */
function pageBox(mark: Mark) {
  const area = box(mark);
  const scroll = mark.scroll;
  if (!area || !scroll) return area;
  return {
    ...area,
    x: area.x + scroll.page.x + scroll.inner.x,
    y: area.y + scroll.page.y + scroll.inner.y,
  };
}

function place(mark: Mark, t: T, number: (value: number) => string) {
  const area = pageBox(mark);
  const size = { width: number(mark.view.width), height: number(mark.view.height) };
  const parts = [
    area &&
      (mark.kind === 'comment'
        ? t('studio.marks.message.point', { x: number(area.x), y: number(area.y), ...size })
        : t('studio.marks.message.box', {
            x: number(area.x),
            y: number(area.y),
            w: number(area.w),
            h: number(area.h),
            ...size,
          })),
    mark.place.journey &&
      t('studio.marks.message.journey', {
        journey: JSON.stringify(mark.place.journey),
        step: number((mark.place.step ?? 0) + 1),
      }),
    mark.place.data && t('studio.marks.message.data', { data: mark.place.data }),
  ];
  return parts.filter(Boolean).join('; ');
}

export function marksMessage(
  sheet: MarkSheet,
  about: { change: string; version: string; pictures: number },
  t: T,
  locale: string,
): string {
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const number = (value: number) => format.format(value);
  const lines = [
    t('studio.marks.message.head', {
      count: sheet.marks.length,
      change: about.change,
      version: about.version,
    }),
    ...(about.pictures ? [t('studio.marks.message.pictures', { count: about.pictures })] : []),
    '',
    ...sheet.marks.map((mark, i) =>
      t('studio.marks.message.mark', {
        n: number(i + 1),
        what: markWhat(mark, t),
        where: markWhere(mark, t),
        place: place(mark, t, number),
        note: mark.note.trim() || t('studio.marks.message.noNote'),
      }),
    ),
  ];
  const more = sheet.more.trim();
  if (more) lines.push('', t('studio.marks.message.more', { text: more }));
  return lines.join('\n');
}
