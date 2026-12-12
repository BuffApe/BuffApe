import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { MarksLayer } from './MarksLayer.tsx';
import { MARKS, type MarkPlace, type MarkTool, marks } from './marks.ts';

const key = 'C-004:v2';
const plant: MarkPlace = { screen: 'Plant detail', device: 'mobile', journey: 'order', step: 1 };
const basket: MarkPlace = { ...plant, screen: 'Basket', step: 2 };
afterEach(() => {
  marks.reset();
  vi.restoreAllMocks();
});

/** A device zoomed to half size: the frame lays the app out at 390 × 844, drawn at 195 × 422. */
function Stage(props: { tool: MarkTool; place: MarkPlace; partAt?: () => Promise<unknown> }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div data-stage style={{ position: 'relative' }}>
      <iframe ref={frame} title="app" />
      <MarksLayer
        tool={props.tool}
        sheet={key}
        place={props.place}
        frame={frame}
        partAt={props.partAt as never}
      />
    </div>
  );
}
function mount(tool: MarkTool, place = plant, partAt?: () => Promise<unknown>) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === 'IFRAME' ? new DOMRect(10, 20, 195, 422) : new DOMRect(0, 0, 400, 600);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === 'IFRAME' ? 390 : 400;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === 'IFRAME' ? 844 : 600;
  });
  const view = render(
    <LoopLocale>
      <Stage tool={tool} place={place} partAt={partAt} />
    </LoopLocale>,
  );
  const layer = document.querySelector('[data-marks-layer]') as HTMLElement;
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 });
  const rerender = (next: MarkTool, where: MarkPlace) =>
    view.rerender(
      <LoopLocale>
        <Stage tool={next} place={where} partAt={partAt} />
      </LoopLocale>,
    );
  return { layer, at, rerender };
}

describe('the marks layer over the framed app', () => {
  it('drags an area, kept in the app’s own px at any zoom', () => {
    const { layer, at } = mount('area');
    fireEvent.pointerDown(layer, at(30, 40));
    fireEvent.pointerMove(layer, at(80, 90));
    fireEvent.pointerUp(layer, at(80, 90));
    expect(marks.sheet(key).marks).toEqual([
      expect.objectContaining({
        kind: 'area',
        box: { x: 40, y: 40, w: 100, h: 100 },
        view: { width: 390, height: 844 },
        place: plant,
      }),
    ]);
    expect(screen.getByRole('button', { name: 'Mark 1: Area' })).toBeTruthy();
  });

  it('draws freehand, and leaves out a tap too small to be a mark', () => {
    const { layer, at } = mount('draw');
    fireEvent.pointerDown(layer, at(20, 30));
    for (const x of [30, 40, 50]) fireEvent.pointerMove(layer, at(x, 30));
    fireEvent.pointerUp(layer, at(50, 30));
    expect(marks.sheet(key).marks[0]).toMatchObject({
      kind: 'draw',
      points: [
        [20, 20],
        [40, 20],
        [60, 20],
        [80, 20],
      ],
    });
  });

  it('pins a comment on the part the app names, and opens its note', async () => {
    const partAt = vi.fn(async () => ({ name: 'Price', box: { x: 0, y: 0, w: 10, h: 10 } }));
    const { layer, at } = mount('comment', plant, partAt);
    await act(async () => {
      fireEvent.pointerDown(layer, at(110, 70));
    });
    expect(partAt).toHaveBeenCalledWith(200, 100);
    expect(await screen.findByRole('region', { name: 'Mark 1: Comment on Price' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What should change at mark 1'), {
      target: { value: 'Show the price with the pot.' },
    });
    expect(marks.sheet(key).marks[0]?.note).toBe('Show the price with the pot.');
  });

  it('says "this spot" when the app names no part', async () => {
    const { layer, at } = mount('comment', plant, async () => undefined);
    await act(async () => {
      fireEvent.pointerDown(layer, at(110, 70));
    });
    expect(screen.getByRole('region', { name: 'Mark 1: Comment on this spot' })).toBeTruthy();
  });

  it('lets the app be used with Select, and keeps every mark across screens until sent', () => {
    const { layer, at, rerender } = mount('area');
    fireEvent.pointerDown(layer, at(30, 40));
    fireEvent.pointerMove(layer, at(80, 90));
    fireEvent.pointerUp(layer, at(80, 90));
    rerender('select', basket);
    expect(layer.style.pointerEvents).toBe('none');
    expect(screen.queryByRole('button', { name: 'Mark 1: Area' })).toBeNull();
    expect(marks.sheet(key).marks).toHaveLength(1);
    rerender('select', plant);
    expect(screen.getByRole('button', { name: 'Mark 1: Area' })).toBeTruthy();
  });

  it('records how far the app was scrolled with every mark, from the app', async () => {
    const scroll = { page: { x: 0, y: 0 }, inner: { x: 0, y: 640 } };
    const partAt = vi.fn(async () => ({ box: { x: 0, y: 0, w: 1, h: 1 }, scroll }));
    const { layer, at } = mount('area', plant, partAt);
    await act(async () => {
      fireEvent.pointerDown(layer, at(30, 40));
      fireEvent.pointerMove(layer, at(80, 90));
      fireEvent.pointerUp(layer, at(80, 90));
    });
    expect(partAt).toHaveBeenCalledWith(40, 40);
    expect(marks.sheet(key).marks[0]).toMatchObject({ kind: 'area', scroll });
    expect(marks.sheet(key).marks[0]?.part).toBeUndefined();
  });

  it('says when the sheet holds the most marks one message takes', () => {
    const { layer, at } = mount('area');
    for (let i = 0; i < MARKS; i++)
      marks.add(key, { kind: 'area', note: '', place: plant, view: { width: 1, height: 1 } });
    fireEvent.pointerDown(layer, at(30, 40));
    fireEvent.pointerMove(layer, at(80, 90));
    fireEvent.pointerUp(layer, at(80, 90));
    expect(marks.sheet(key).marks).toHaveLength(MARKS);
    expect(
      screen.getByText('That is the most marks one message takes. Send these first.'),
    ).toBeTruthy();
  });

  it('opens a note on the side where it covers no other mark', () => {
    const { at } = mount('select');
    const view = { width: 390, height: 844 };
    const point = (x: number, y: number) => ({ x, y, w: 0, h: 0 });
    act(() => {
      marks.add(key, { kind: 'comment', note: '', place: plant, view, box: point(20, 40) });
      marks.add(key, { kind: 'comment', note: '', place: plant, view, box: point(200, 40) });
    });
    void at;
    fireEvent.click(screen.getByRole('button', { name: 'Mark 1: Comment on this spot' }));
    // To its right would cover mark 2 (at 110, 40 on the layer): it opens under its number.
    const note = screen.getByRole('region', { name: 'Mark 1: Comment on this spot' });
    expect(note.style.transform).toBe('translate(8px, 68px)');
    // Placed from the layer's left, so a right-to-left note does not start at the right edge.
    expect([note.style.left, note.style.top, note.style.insetInlineStart]).toEqual([
      '0px',
      '0px',
      '',
    ]);
  });
});
