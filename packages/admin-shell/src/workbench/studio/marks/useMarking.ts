// Where the framed app sits under the marks layer, and the pointer work of each tool. Every mark
// is kept in the app's own px (its page as the frame lays it out), so the layer draws it at any
// zoom and the snapshot's browser draws it at the device's size.
import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { DRAWN_POINTS, type Mark, type MarkTool } from './marks.ts';

export interface FrameGeometry {
  /** The frame's offset inside the layer, in layer px. */
  x: number;
  y: number;
  /** Layer px per app px (the stage may zoom the device to fit). */
  scale: number;
  /** The app's page size, in its own px. */
  width: number;
  height: number;
}

/** Follows the frame's place and zoom under the layer as either resizes. */
export function useFrameGeometry(
  layer: RefObject<HTMLElement | null>,
  frame: RefObject<HTMLElement | null>,
) {
  const [geometry, setGeometry] = useState<FrameGeometry>();
  useLayoutEffect(() => {
    const measure = () => {
      const element = frame.current;
      const own = layer.current?.getBoundingClientRect();
      if (!element || !own) return setGeometry(undefined);
      const rect = element.getBoundingClientRect();
      const width = element.clientWidth || rect.width;
      const height = element.clientHeight || rect.height;
      const scale = width ? rect.width / width : 1;
      const next = { x: rect.left - own.left, y: rect.top - own.top, scale, width, height };
      setGeometry((current) =>
        current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    if (frame.current) observer.observe(frame.current);
    if (layer.current) observer.observe(layer.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [layer, frame]);
  return geometry;
}

type Draft = { kind: 'area' | 'draw'; points: [number, number][] };
export type NewMark = Pick<Mark, 'kind' | 'box' | 'points'>;
const SMALLEST = 6;
const STEP = 3;

/** The pointer handlers for the chosen tool; a finished shape is handed to `onMark`. */
export function useMarkingPointer(
  tool: MarkTool,
  geometry: FrameGeometry | undefined,
  layer: RefObject<HTMLElement | null>,
  onMark: (mark: NewMark) => void,
) {
  const [draft, setDraft] = useState<Draft>();
  const drafting = useRef<Draft>(undefined);
  const toApp = (event: PointerEvent): [number, number] | undefined => {
    const own = layer.current?.getBoundingClientRect();
    if (!geometry || !own) return;
    const x = (event.clientX - own.left - geometry.x) / geometry.scale;
    const y = (event.clientY - own.top - geometry.y) / geometry.scale;
    if (x < 0 || y < 0 || x > geometry.width || y > geometry.height) return;
    return [Math.round(x), Math.round(y)];
  };
  const set = (next: Draft | undefined) => {
    drafting.current = next;
    setDraft(next);
  };
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const point = toApp(event);
    if (!point || tool === 'select' || event.button !== 0) return;
    event.preventDefault();
    if (tool === 'comment') return onMark({ kind: 'comment', box: { ...xy(point), w: 0, h: 0 } });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    set({ kind: tool, points: [point] });
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drafting.current;
    const point = current && toApp(event);
    if (!current || !point) return;
    if (current.kind === 'area')
      return set({ ...current, points: [current.points[0] ?? point, point] });
    const last = current.points.at(-1) ?? point;
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) < STEP) return;
    if (current.points.length < DRAWN_POINTS)
      set({ ...current, points: [...current.points, point] });
  };
  const onPointerUp = () => {
    const current = drafting.current;
    set(undefined);
    if (!current) return;
    if (current.kind === 'draw') {
      if (current.points.length >= 2) onMark({ kind: 'draw', points: current.points });
      return;
    }
    const box = draftBox(current.points);
    if (box && box.w >= SMALLEST && box.h >= SMALLEST) onMark({ kind: 'area', box });
  };
  return {
    draft,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => set(undefined) },
  };
}

const xy = ([x, y]: [number, number]) => ({ x, y });

export function draftBox(points: readonly (readonly [number, number])[]) {
  const [a, b] = [points[0], points.at(-1)];
  if (!a || !b) return;
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.abs(a[0] - b[0]),
    h: Math.abs(a[1] - b[1]),
  };
}
