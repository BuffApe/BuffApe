// The snapshot's page checks, as pure functions of what the browser measured (`measure.ts`):
// text that skipped translation, text cut off by its box, and touch targets too small to tap.
// Text too faint to read is `readable.ts`.
import type { PrototypeCheck } from '@buffcore/contracts/prototype';
import { minimumTouchTarget } from '@buffcore/tokens';
import { number, t } from './messages.ts';

/** The smallest comfortable touch target, in CSS pixels (Apple's guideline, WCAG 2.5.5). */
export const MIN_TARGET = minimumTouchTarget;
/** Sizes are rounded to whole pixels: a pixel more than the box isn't cutting anything off. */
const SLACK = 1;

export interface Size {
  width: number;
  height: number;
}

/** What a scene page shows, measured in the browser. */
export interface Measured {
  /** Each visible text node, trimmed. */
  texts: string[];
  /** Elements that clip (`overflow: hidden` or `clip`) and hold more than their box. */
  clips: { element: string; text: string; box: Size; content: Size }[];
  /** Each visible interactive element: buttons, links, fields, anything focusable. */
  targets: { element: string; label: string; width: number; height: number }[];
  /** Boxes past the viewport's inline edges (or an ancestor's that clips), no scroller holding them. */
  edges: { element: string; text: string; left: number; right: number; from: number; to: number }[];
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
export const short = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);
const size = ({ width, height }: Size) => `${Math.round(width)}×${Math.round(height)}`;
const unique = (list: string[]) => [...new Set(list)];

/** Every word of a scene's sample data: data shows as written, in every language. */
export function dataWords(props: unknown): Set<string> {
  const found = new Set<string>();
  const seen = new Set<object>();
  const walk = (value: unknown): void => {
    if (typeof value === 'string') for (const word of words(value)) found.add(word);
    else if (value && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      for (const inner of Object.values(value)) walk(inner);
    }
  };
  walk(props);
  return found;
}

/**
 * The words `Intl` writes in English dates, times, relative times, lists and durations (the
 * console's "640 ms"), and the names of these languages (in English and in themselves).
 */
export function intlWords(languages: readonly string[] = [], locale = 'en'): Set<string> {
  const found = new Set<string>();
  const add = (text: string) => {
    for (const word of words(text)) found.add(word);
  };
  const at = (month: number, day: number, hour: number) =>
    new Date(Date.UTC(2026, month, day, hour));
  for (let m = 0; m < 12; m++) {
    for (const month of ['long', 'short'] as const)
      add(new Intl.DateTimeFormat(locale, { month, timeZone: 'UTC' }).format(at(m, 14, 12)));
  }
  for (let d = 0; d < 7; d++) {
    for (const weekday of ['long', 'short'] as const)
      add(new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(at(0, 4 + d, 12)));
  }
  for (const dateStyle of ['full', 'long', 'medium', 'short'] as const) {
    for (const hour of [9, 15]) {
      const format = new Intl.DateTimeFormat(locale, {
        dateStyle,
        timeStyle: 'short',
        timeZone: 'UTC',
      });
      add(format.format(at(0, 4, hour)));
    }
  }
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const unit of ['second', 'minute', 'hour', 'day', 'week', 'month', 'year'] as const) {
    for (const n of [-2, -1, 0, 1, 2]) add(relative.format(n, unit));
  }
  for (const type of ['conjunction', 'disjunction'] as const)
    add(new Intl.ListFormat(locale, { type }).format(['1', '2', '3']));
  for (const unit of ['millisecond', 'second'] as const) {
    for (const unitDisplay of ['short', 'long', 'narrow'] as const) {
      const format = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay });
      for (const n of [1, 2]) add(format.format(n));
    }
  }
  for (const language of languages) {
    for (const reader of [locale, language])
      add(new Intl.DisplayNames([reader], { type: 'language' }).of(language) ?? '');
  }
  return found;
}

/**
 * In `en-XA` every translated letter is accented, so a word in plain ASCII letters skipped
 * `t()`, unless it is the scene's data or something `Intl` wrote. Returns those texts.
 */
export function hardCodedText(texts: readonly string[], allowed: ReadonlySet<string>): string[] {
  // A word glued to a placeholder's value ("Ĥéļļóana") passes when its ASCII part is data.
  const plain = (word: string) =>
    !allowed.has(word) && (word.match(/[a-z]{2,}/g) ?? []).some((run) => !allowed.has(run));
  return unique(texts.filter((text) => words(text).some(plain)).map(short));
}

/**
 * Elements that cut off interface text: what they hold is bigger than their box, and it isn't
 * only the scene's data (sample data may be cut off by design, like a note's first lines).
 * One-pixel boxes are the screen-reader-only pattern, not clipping.
 */
export function clippedText(clips: Measured['clips'], data: ReadonlySet<string>): string[] {
  return unique(
    clips
      .filter(
        ({ box, content, text }) =>
          box.width > 1 &&
          box.height > 1 &&
          (content.width > box.width + SLACK || content.height > box.height + SLACK) &&
          words(text).some((word) => /\p{L}/u.test(word) && !data.has(word)),
      )
      .map((c) => `${c.element} "${short(c.text)}": ${size(c.content)} in ${size(c.box)}`),
  );
}

/** Boxes that run past the page's inline edges with nothing to scroll them into reach. */
export function clippedEdges(edges: Measured['edges']): string[] {
  return unique(
    edges
      .filter((e) => e.left < e.from - SLACK || e.right > e.to + SLACK)
      .map(
        (e) =>
          `${e.element} "${short(e.text)}": ${Math.round(e.left)} to ${Math.round(e.right)}, held to ${Math.round(e.from)} to ${Math.round(e.to)}`,
      ),
  );
}

/** Interactive elements under 44 pixels wide or tall. */
export function smallTargets(targets: Measured['targets']): string[] {
  return unique(
    targets
      .filter((t) => Math.round(t.width) < MIN_TARGET || Math.round(t.height) < MIN_TARGET)
      .map(({ element, label, width, height }) =>
        t('prototype.smallTarget', {
          element,
          label: short(label),
          width: number(Math.round(width)),
          height: number(Math.round(height)),
          target: number(MIN_TARGET),
          icon: number(24),
        }),
      ),
  );
}

/** Which checks apply to one load of a scene page, and what they found. */
export function pageProblems(
  measured: Measured,
  look: {
    surface: 'app' | 'admin';
    locale: string;
    /** The product's first language: touch targets are measured once, in it. */
    first: string;
    data: ReadonlySet<string>;
    intl: ReadonlySet<string>;
  },
): [PrototypeCheck, string][] {
  const { surface, locale, first, data, intl } = look;
  const found: [PrototypeCheck, string][] = [];
  if (locale === 'en-XA') {
    const allowed = new Set([...data, ...intl]);
    for (const text of hardCodedText(measured.texts, allowed)) found.push(['text', text]);
  }
  for (const clip of clippedText(measured.clips, data)) found.push(['overflow', clip]);
  if (surface === 'app' && locale === first) {
    for (const target of smallTargets(measured.targets)) found.push(['target', target]);
  }
  return found;
}
