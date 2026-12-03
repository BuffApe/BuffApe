// The marks layer: over the framed app, the chosen tool pins a numbered comment on a part (the app
// says which: "Comment on Price"), drags a dashed area or draws freehand. Only the marks made on
// this screen and device are drawn; all of them stay in the sheet until they are sent.
import { useT } from '@buffcore/i18n/react';
import { type RefObject, useRef, useState } from 'react';
import type { PrototypePart } from '../loop/prototype-part.ts';
import { MarkNumber } from './MarkNumber.tsx';
import {
  MARKS,
  type Mark,
  type MarkPlace,
  type MarkTool,
  marks,
  samePlace,
  useMarkSheet,
} from './marks.ts';
import { markWhat } from './marks-message.ts';
import { PinNote } from './PinNote.tsx';
import {
  draftBox,
  type FrameGeometry,
  type NewMark,
  useFrameGeometry,
  useMarkingPointer,
} from './useMarking.ts';

export interface MarksLayerProps {
  tool: MarkTool;
  /** The sheet the marks go in: one per change and version. */
  sheet: string;
  /** The screen and device on view now. */
  place: MarkPlace;
  /** The framed app the layer lies over (it may be zoomed; the layer follows). */
  frame: RefObject<HTMLElement | null>;
  /** The bridge's "part at this point"; without it a comment is on "this spot". */
  partAt?: (x: number, y: number) => Promise<PrototypePart | undefined>;
}

const stroke = {
  fill: 'none',
  stroke: 'var(--info-solid)',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Shape({ kind, box, points }: Pick<Mark, 'kind' | 'box' | 'points'>) {
  if (kind === 'area' && box)
    return (
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        rx={4}
        vectorEffect="non-scaling-stroke"
        style={{ ...stroke, strokeDasharray: '6 4' }}
      />
    );
  if (kind === 'draw' && points)
    return (
      <polyline
        points={points.map(([x, y]) => `${x},${y}`).join(' ')}
        vectorEffect="non-scaling-stroke"
        style={{ ...stroke, strokeWidth: 3 }}
      />
    );
  return null;
}

/** Where a mark's number sits, in app px: a comment's point, an area's corner, a drawing's start. */
function anchor(mark: Pick<Mark, 'box' | 'points'>) {
  const first = mark.points?.[0];
  return mark.box ? { x: mark.box.x, y: mark.box.y } : { x: first?.[0] ?? 0, y: first?.[1] ?? 0 };
}

const toLayer = (g: FrameGeometry, point: { x: number; y: number }) => ({
  x: g.x + point.x * g.scale,
  y: g.y + point.y * g.scale,
});

export function MarksLayer({ tool, sheet, place, frame, partAt }: MarksLayerProps) {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const geometry = useFrameGeometry(layer, frame);
  const all = useMarkSheet(sheet).marks;
  const [open, setOpen] = useState<number>();
  const add = (shape: NewMark) => {
    if (!geometry) return;
    const view = { width: Math.round(geometry.width), height: Math.round(geometry.height) };
    const id = marks.add(sheet, { ...shape, note: '', place, view });
    if (id === undefined) return;
    if (shape.kind === 'comment') setOpen(id);
    // The app says which part is there (a comment's name) and how far it is scrolled (every mark).
    const at = anchor(shape);
    const answer = partAt?.(at.x, at.y);
    if (answer) marks.asked(id, answer);
    void answer?.then((part) => {
      const name = shape.kind === 'comment' && part?.name ? { part: part.name } : {};
      if (part)
        marks.update(sheet, id, { ...name, ...(part.scroll ? { scroll: part.scroll } : {}) });
    });
  };
  const { draft, handlers } = useMarkingPointer(tool, geometry, layer, add);
  const here = all
    .map((mark, i) => ({ mark, n: i + 1 }))
    .filter(({ mark }) => samePlace(mark.place, place));
  const opened = here.find(({ mark }) => mark.id === open);
  const marking = tool !== 'select';
  const full = marking && all.length >= MARKS;
  return (
    <div
      ref={layer}
      dir="ltr"
      data-marks-layer={tool}
      {...(marking ? handlers : {})}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: marking ? 'auto' : 'none',
        cursor: marking ? 'crosshair' : undefined,
        touchAction: marking ? 'none' : undefined,
        zIndex: 1,
      }}
    >
      {geometry && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          style={{
            position: 'absolute',
            insetBlockStart: 0,
            insetInlineStart: 0,
            inlineSize: geometry.width * geometry.scale,
            blockSize: geometry.height * geometry.scale,
            transform: `translate(${geometry.x}px, ${geometry.y}px)`,
            overflow: 'visible',
          }}
        >
          {here.map(({ mark }) => (
            <Shape key={mark.id} {...mark} />
          ))}
          {draft && (
            <Shape
              kind={draft.kind}
              points={draft.points}
              box={draft.kind === 'area' ? draftBox(draft.points) : undefined}
            />
          )}
        </svg>
      )}
      {geometry && (
        <ol
          aria-label={t('studio.marks.layer')}
          style={{ listStyle: 'none', margin: 0, padding: 0 }}
        >
          {here.map(({ mark, n }) => {
            const at = toLayer(geometry, anchor(mark));
            return (
              <li key={mark.id}>
                <button
                  type="button"
                  aria-label={t('studio.marks.mark.open', { n, what: markWhat(mark, t) })}
                  aria-expanded={open === mark.id}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => setOpen(open === mark.id ? undefined : mark.id)}
                  style={{
                    position: 'absolute',
                    insetBlockStart: 0,
                    insetInlineStart: 0,
                    transform: `translate(calc(${at.x}px - var(--target) / 2), calc(${at.y}px - var(--target) / 2))`,
                    inlineSize: 'var(--target)',
                    blockSize: 'var(--target)',
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    display: 'grid',
                    placeItems: 'center',
                    cursor: 'pointer',
                    pointerEvents: 'auto',
                  }}
                >
                  <MarkNumber n={n} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {full && (
        <p
          role="status"
          style={{
            position: 'absolute',
            insetBlockStart: 'var(--space-2)',
            insetInlineStart: 'var(--space-2)',
            insetInlineEnd: 'var(--space-2)',
            margin: 0,
            padding: 'var(--space-2) var(--space-3)',
            background: 'var(--attention-tint)',
            color: 'var(--attention-ink)',
            border: 'var(--border-width-hairline) solid var(--attention-border)',
            borderRadius: 'var(--radius-panel)',
            fontSize: 'var(--font-size-caption)',
          }}
        >
          {t('studio.marks.full')}
        </p>
      )}
      {geometry && opened && (
        <PinNote
          sheet={sheet}
          mark={opened.mark}
          n={opened.n}
          at={noteAt(
            geometry,
            anchor(opened.mark),
            layer.current,
            here
              .filter(({ mark }) => mark.id !== opened.mark.id)
              .map(({ mark }) => toLayer(geometry, anchor(mark))),
          )}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}

/**
 * The note box beside its number, never over it: to its right, its left, under it or over it,
 * the first with room that covers the fewest other marks' numbers, kept inside the layer.
 */
function noteAt(
  g: FrameGeometry,
  point: { x: number; y: number },
  layer: HTMLElement | null,
  others: readonly { x: number; y: number }[] = [],
) {
  const at = toLayer(g, point);
  const width = layer?.clientWidth ?? 0;
  const height = layer?.clientHeight ?? 0;
  const box = Math.min(320, width - 16);
  const tall = 200;
  const clampX = (x: number) => Math.max(8, Math.min(x, width - box - 8));
  const clampY = (y: number) => Math.max(8, Math.min(y, height - tall));
  const sides = [
    { fits: at.x + 24 + box <= width - 8, x: at.x + 24, y: clampY(at.y - 12) },
    { fits: at.x - 24 - box >= 8, x: at.x - 24 - box, y: clampY(at.y - 12) },
    { fits: at.y + 28 + tall <= height, x: clampX(at.x - box / 2), y: at.y + 28 },
    { fits: at.y - 28 - tall >= 8, x: clampX(at.x - box / 2), y: at.y - 28 - tall },
  ].filter((side) => side.fits);
  // A number is half a touch target wide each way (about 22 px).
  const covers = (side: { x: number; y: number }) =>
    others.filter(
      (o) =>
        o.x > side.x - 22 &&
        o.x < side.x + box + 22 &&
        o.y > side.y - 22 &&
        o.y < side.y + tall + 22,
    ).length;
  const best = sides.reduce<(typeof sides)[number] | undefined>(
    (found, side) => (!found || covers(side) < covers(found) ? side : found),
    undefined,
  );
  if (best) return { x: best.x, y: best.y };
  return { x: clampX(at.x - box / 2), y: Math.max(8, at.y - 28 - tall) };
}
