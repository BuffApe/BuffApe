// Layout hints, as pure functions of the boxes `layout-measure.ts` read: siblings that overlap
// with neither one a layer, an edge a few pixels off the edge its siblings share, a sibling of the
// same component with other padding or gaps, and space between siblings that is no step of the
// theme's spacing scale. Hints to review, never failures: a person or the critique decides.
import type { LayoutBox } from './layout-measure.ts';

export type LayoutFinding =
  | { kind: 'overlap'; element: string; other: string; width: number; height: number }
  | { kind: 'edge'; element: string; offset: number; edge: number; count: number }
  | { kind: 'padding'; element: string; own: string; usual: string; count: number }
  | { kind: 'gap'; element: string; other: string; gap: number; token: string; value: number };

export type LayoutKind = LayoutFinding['kind'];

/** Pixels below which two boxes count as touching, and edges as shared (subpixel rounding). */
const SLACK = 1;
/** An edge further off than this is an indent on purpose, not a slip. */
const NEAR = 4;
/** Pairs looked at in one parent before only neighbours are compared. */
const PAIRS = 200;
/** Siblings that share a padding before one with another padding is a slip. */
const SAME = 3;
/** The fine steps of the scale: wider spaces are set by widths, centring or growth. */
const FINE = 6;
/** Prose, spaced by its type's own rhythm (em), not by the spacing scale. */
const PROSE = /^(p|h[1-6]|ul|ol|li|dl|dt|dd|blockquote|pre|hr|figure|table)$/;

const round = (n: number) => Math.round(n * 10) / 10;
const spacing = (box: LayoutBox) =>
  `${box.padding.map(round).join(' ')} / ${box.gap.map(round).join(' ')}`;

/** Siblings in the flow (layers are left out before) that cover each other. */
function overlaps(kids: readonly LayoutBox[]): LayoutFinding[] {
  const found: LayoutFinding[] = [];
  const flat = kids.filter((box) => box.w > SLACK && box.h > SLACK);
  for (let i = 0; i < flat.length; i++) {
    const last = flat.length > PAIRS ? Math.min(i + 2, flat.length) : flat.length;
    for (let j = i + 1; j < last; j++) {
      const a = flat[i] as LayoutBox;
      const b = flat[j] as LayoutBox;
      const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (width > SLACK && height > SLACK)
        found.push({
          kind: 'overlap',
          element: b.name,
          other: a.name,
          width: round(width),
          height: round(height),
        });
    }
  }
  return found;
}

/** Where a child shows on its parent's cross axis: its start, centre or end edge. */
function crossEdge(parent: LayoutBox, box: LayoutBox): number | undefined {
  const own = box.self === 'auto' || box.self === 'normal' ? parent.align : box.self;
  const at = /center/.test(own) ? 'center' : /end/.test(own) ? 'end' : /base/.test(own) ? '' : 's';
  if (!at) return undefined;
  const row = parent.flow === 'row';
  // An unframed box shows only its content: its edge is inside its padding. So does a box that
  // bleeds past its parent by its own padding (a negative margin, room for a focus ring).
  const bleeds = box.margin.every((side, i) => side < 0 && side === -(box.padding[i] ?? 0));
  const [top, inlineEnd, bottom, inlineStart] = box.framed && !bleeds ? [0, 0, 0, 0] : box.padding;
  const sign = parent.rtl ? -1 : 1;
  const start = row ? box.y + top : (parent.rtl ? box.x + box.w : box.x) + sign * inlineStart;
  const end = row
    ? box.y + box.h - bottom
    : (parent.rtl ? box.x : box.x + box.w) - sign * inlineEnd;
  return at === 'center' ? (start + end) / 2 : at === 'end' ? end : start;
}

function edges(parent: LayoutBox, kids: readonly LayoutBox[]): LayoutFinding[] {
  if (parent.flow === 'other' || parent.wrap) return [];
  // An icon or decoration is aligned by eye (optically), so only boxes with text are compared.
  const placed = kids.flatMap((box) => {
    const edge = !box.bare ? crossEdge(parent, box) : undefined;
    return edge === undefined ? [] : [{ box, edge }];
  });
  // The edge most children share (sorted, so each count is one sweep), when at least two do.
  const sorted = placed.map((one) => one.edge).sort((a, b) => a - b);
  let shared = { edge: 0, count: 0 };
  for (let i = 0, from = 0, to = 0; i < sorted.length; i++) {
    const edge = sorted[i] as number;
    while ((sorted[from] as number) < edge - SLACK) from++;
    while (to < sorted.length && (sorted[to] as number) <= edge + SLACK) to++;
    if (to - from > shared.count) shared = { edge, count: to - from };
  }
  // A child off it, when the others sharing it are most of the others.
  const most = shared.count >= 2 && shared.count * 2 > placed.length - 1;
  return placed.flatMap(({ box, edge }) => {
    const offset = Math.abs(edge - shared.edge);
    if (!most || offset <= SLACK || offset > NEAR) return [];
    const { count } = shared;
    return [
      {
        kind: 'edge' as const,
        element: box.name,
        offset: round(offset),
        edge: round(shared.edge),
        count,
      },
    ];
  });
}

function paddings(kids: readonly LayoutBox[]): LayoutFinding[] {
  const found: LayoutFinding[] = [];
  for (const group of Object.values(Object.groupBy(kids, (box) => box.kind))) {
    if (!group || group.length < 3) continue;
    const counts = Object.groupBy(group, spacing);
    const [usual, same] =
      Object.entries(counts).sort((a, b) => (b[1]?.length ?? 0) - (a[1]?.length ?? 0))[0] ?? [];
    const sample = same?.[0];
    // Only a component that has padding of its own: a bare wrapper beside a padded one is two kinds.
    if (!usual || !same || !sample || same.length < SAME || same.length * 2 <= group.length)
      continue;
    if (!sample.padding.some((side) => side > SLACK)) continue;
    const usualSides = [...sample.padding, ...sample.gap];
    for (const [at, box] of group.entries()) {
      const off = [...box.padding, ...box.gap].flatMap((n, i) =>
        Math.abs(n - (usualSides[i] ?? 0)) > SLACK ? [i] : [],
      );
      // The first of a list may drop its top padding and the last its bottom (a list's ends).
      const end =
        off.length === 1 &&
        ((at === 0 && off[0] === 0) || (at === group.length - 1 && off[0] === 2));
      if (off.length && !end)
        found.push({
          kind: 'padding',
          element: box.name,
          own: spacing(box),
          usual,
          count: same.length,
        });
    }
  }
  return found;
}

/** The spacing scale's steps in pixels, by token, at the scene's scale. */
export type Steps = readonly (readonly [token: string, value: number])[];

function gaps(parent: LayoutBox, kids: readonly LayoutBox[], steps: Steps): LayoutFinding[] {
  if (parent.flow === 'other' || /space|stretch/.test(parent.justify)) return [];
  const row = parent.flow === 'row';
  const fine = steps.slice(0, FINE);
  const widest = fine.at(-1)?.[1] ?? 0;
  const found: LayoutFinding[] = [];
  for (let i = 1; i < kids.length; i++) {
    const a = kids[i - 1] as LayoutBox;
    const b = kids[i] as LayoutBox;
    // A wrapped row's next line, or boxes not side by side, have no gap between them to measure.
    const across = row
      ? Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      : Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (across <= 0 || PROSE.test(a.tag) || PROSE.test(b.tag)) continue;
    const between = row
      ? Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
      : Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
    // Neighbours that keep the same room outside (a margin giving back a thinner border, so a
    // selected one's thicker border moves nothing) are spaced by their outer edges.
    const [after, before] = row ? [1, 3] : [2, 0];
    const kept = a.outside[after] === b.outside[before] && (a.outside[after] ?? 0) > 0;
    const gap = kept ? between - (a.margin[after] ?? 0) - (b.margin[before] ?? 0) : between;
    // A hairline under the smallest step is a separator, not spacing.
    if (gap < (steps[0]?.[1] ?? 0) - SLACK / 2 || gap > widest + SLACK / 2) continue;
    if (steps.some(([, value]) => Math.abs(gap - value) <= SLACK / 2)) continue;
    const [token, value] = fine.reduce((best, step) =>
      Math.abs(step[1] - gap) < Math.abs(best[1] - gap) ? step : best,
    );
    found.push({
      kind: 'gap',
      element: b.name,
      other: a.name,
      gap: round(gap),
      token,
      value: round(value),
    });
  }
  return found;
}

/** Every hint on one look's boxes, given its spacing scale. */
export function layoutFindings(boxes: readonly LayoutBox[], steps: Steps): LayoutFinding[] {
  const kids = new Map<number, LayoutBox[]>();
  for (const box of boxes) {
    if (box.parent < 0) continue;
    const list = kids.get(box.parent) ?? [];
    list.push(box);
    kids.set(box.parent, list);
  }
  const found: LayoutFinding[] = [];
  for (const [at, all] of kids) {
    const parent = boxes[at];
    if (!parent) continue;
    const flowing = all.filter((box) => box.flows);
    found.push(...overlaps(flowing), ...edges(parent, flowing), ...paddings(all));
    if (steps.length) found.push(...gaps(parent, flowing, steps));
  }
  return found;
}

/** The theme's spacing scale at a scene's scale, smallest first, without `0`. */
export function spacingSteps(space: Readonly<Record<string, number>>, scale = 1): Steps {
  return Object.entries(space)
    .filter(([, value]) => value > 0)
    .map(([token, value]) => [token, value * scale] as const)
    .sort((a, b) => a[1] - b[1]);
}
