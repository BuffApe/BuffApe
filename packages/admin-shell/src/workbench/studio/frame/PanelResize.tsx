// The chat panel's inner edge on a desktop: drag it, or focus it and use the arrow keys, to make the
// panel wider or narrower; a double-click goes back to the studio's own width. The width is kept
// between a floor that keeps the chat readable and a ceiling that leaves the page room to work.
import { useT } from '@buffcore/i18n/react';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

/** The narrowest the chat gets, and the room the page always keeps beside it. */
export const PANEL_MIN = 320;
export const PAGE_MIN = 480;
const STEP = 16;
const BIG_STEP = 64;

/** The panel's width now, and the widest it may be, from the frame's own geometry. */
function measure(handle: HTMLElement) {
  const pane = handle.parentElement;
  const grid = pane?.parentElement;
  const rail = grid?.querySelector<HTMLElement>('[data-studio-pane="loop"]');
  const width = pane?.getBoundingClientRect().width ?? PANEL_MIN;
  const room =
    (grid?.getBoundingClientRect().width ?? 0) - (rail?.getBoundingClientRect().width ?? 0);
  const max = Math.max(PANEL_MIN, room - PAGE_MIN);
  const rtl = !!grid && getComputedStyle(grid).direction === 'rtl';
  return { width, max, rtl };
}

const within = (width: number, max: number) =>
  Math.round(Math.min(max, Math.max(PANEL_MIN, width)));

export function PanelResize({
  width,
  onWidth,
}: {
  /** The person's width, or undefined for the studio's own. */
  width?: number;
  onWidth: (width: number | undefined) => void;
}) {
  const t = useT();
  const drag = useRef<{ x: number; width: number; max: number; rtl: boolean }>(undefined);
  const [dragging, setDragging] = useState(false);
  const [shown, setShown] = useState<{ now: number; max: number }>();
  const show = (now: number, max: number) => setShown({ now, max });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const { width: now, max, rtl } = measure(event.currentTarget);
    drag.current = { x: event.clientX, width: now, max, rtl };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    event.preventDefault();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    // The edge is the panel's start: moving it toward the page widens the panel.
    const moved = start.rtl ? event.clientX - start.x : start.x - event.clientX;
    const next = within(start.width + moved, start.max);
    show(next, start.max);
    onWidth(next);
  };
  const end = () => {
    drag.current = undefined;
    setDragging(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { width: now, max, rtl } = measure(event.currentTarget);
    const step = event.shiftKey ? BIG_STEP : STEP;
    const wider = rtl ? 'ArrowRight' : 'ArrowLeft';
    const narrower = rtl ? 'ArrowLeft' : 'ArrowRight';
    const next =
      event.key === wider
        ? now + step
        : event.key === narrower
          ? now - step
          : event.key === 'Home'
            ? PANEL_MIN
            : event.key === 'End'
              ? max
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    const kept = within(next, max);
    show(kept, max);
    onWidth(kept);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a window splitter is a focusable separator; <hr> takes no focus or keys
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('studio.frame.panel.resize')}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={shown?.max}
      aria-valuenow={shown?.now ?? width}
      tabIndex={0}
      className="ac-resize-handle"
      data-dragging={dragging ? '' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const { width: now, max } = measure(event.currentTarget);
        show(Math.round(now), max);
      }}
      onDoubleClick={() => {
        setShown(undefined);
        onWidth(undefined);
      }}
    />
  );
}
