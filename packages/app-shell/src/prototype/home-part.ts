// The studio's marking asks which part of the app is at a point, to name a comment ("Comment on
// Price"). Development only, like the rest of the prototype home. The answer carries the part's
// name (its accessible label or test id), its box and the scroll, never the app's data.

export type PrototypePartAsk = { ask: number; x: number; y: number };
export type PrototypePart = { name?: string; box: { x: number; y: number; w: number; h: number } };
type Point = { x: number; y: number };

/**
 * How far the page and its tallest scroller (the box a screen's content scrolls in) are scrolled,
 * so a picture of this screen can be scrolled the same way. The studio's picture finds the scroller
 * by the same rule.
 */
export function scrolled(page: Document = document): { page: Point; inner: Point } {
  const view = page.defaultView;
  let inner: Element | undefined;
  let most = 0;
  const all = page.body?.querySelectorAll('*') ?? [];
  for (let i = 0; i < all.length && i < 20_000; i++) {
    const el = all[i] as Element;
    const room = el.scrollHeight - el.clientHeight;
    if (room > most && /auto|scroll|overlay/.test(view?.getComputedStyle(el).overflowY ?? '')) {
      most = room;
      inner = el;
    }
  }
  const whole = (value = 0) => Math.max(0, Math.round(value));
  return {
    page: { x: whole(view?.scrollX), y: whole(view?.scrollY) },
    inner: { x: whole(inner?.scrollLeft), y: whole(inner?.scrollTop) },
  };
}

const allowed = new Set(['type', 'version', 'navigation', 'document', 'ask', 'x', 'y']);
/** A name is one short line: a label longer than this is not a part's name. */
export const PART_NAME = 80;
const coordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000;

/**
 * One part ask, read strictly: it arrives only on this document's private port (the studio's end
 * of the hello), names the current navigation and document nonce, and carries an ask number and a
 * point in the page. It grants nothing: the app only reads which element is drawn there.
 */
export function prototypePartAsk(
  data: unknown,
  expected: { navigation: string; nonce?: string },
): PrototypePartAsk | undefined {
  if (typeof data !== 'string' || data.length > 512 || !expected.nonce) return;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(data);
  } catch {
    return;
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.has(key)) ||
    value.type !== 'ape:prototype:part' ||
    value.version !== 2 ||
    value.navigation !== expected.navigation ||
    value.document !== expected.nonce
  )
    return;
  const { ask, x, y } = value;
  if (typeof ask !== 'number' || !Number.isInteger(ask) || ask < 1 || ask > 1_000_000) return;
  if (!coordinate(x) || !coordinate(y)) return;
  return { ask, x, y };
}

/** The part's own name: its accessible label, else its test id in words; else none. */
function nameOf(element: Element): string | undefined {
  const label = element.getAttribute('aria-label') ?? '';
  const id = element.getAttribute('data-testid') ?? '';
  const words = (label || id.replace(/[-_.]+/g, ' ')).replace(/\s+/g, ' ').trim();
  return words && words.length <= PART_NAME ? words : undefined;
}

/** The nearest element at the point with a name, with its box; the element itself without one. */
export function partAt(x: number, y: number, page: Document = document): PrototypePart | undefined {
  const hit = page.elementFromPoint(x, y);
  if (!hit) return;
  let named: Element | null = hit;
  for (let depth = 0; named && depth < 12; depth++, named = named.parentElement) {
    const name = nameOf(named);
    if (name) return { name, box: boxOf(named) };
  }
  return { box: boxOf(hit) };
}

function boxOf(element: Element) {
  const r = element.getBoundingClientRect();
  const round = (value: number) => Math.max(0, Math.round(value));
  return { x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) };
}

/** The answer to one ask: the ask's number, the part's name and box, and how far it is scrolled. */
export function partAnswer(
  expected: { navigation: string; nonce: string },
  ask: PrototypePartAsk,
  part: PrototypePart | undefined,
  scroll = scrolled(),
): string {
  return JSON.stringify({
    type: 'ape:prototype:spot',
    version: 2,
    navigation: expected.navigation,
    document: expected.nonce,
    ask: ask.ask,
    ...(part?.name ? { name: part.name } : {}),
    box: part?.box ?? { x: Math.round(ask.x), y: Math.round(ask.y), w: 0, h: 0 },
    scroll,
  });
}
