// Marking wired into the prototype workspace (0.8.45): the bar's tools draw on the stage's screen,
// each mark records the app, device and step shown, the line above the device holds the hint, the
// console has no marking yet and says why, the foot bar counts the marks, and a listed mark is
// shown again.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeFrameNarrow, StudioPaneContext } from '../frame/layout.ts';
import { PrototypePreview, type PrototypePreviewProps } from '../loop/PrototypePreview.tsx';
import { PrototypeWorkspace } from '../loop/workspace-state.tsx';
import { marks } from './marks.ts';
import { useWorkspaceMarks } from './WorkspaceMarks.tsx';

const key = 'C-004:v2';
afterEach(() => {
  marks.reset();
  vi.restoreAllMocks();
});

const roles = [
  {
    role: 'Member',
    where: 'app' as const,
    journeys: [
      { id: 'order', name: 'Order a plant', steps: ['List', 'Plant', 'Basket'], data: '' },
      { id: 'later', name: 'Not built yet', steps: ['One', 'Two'], data: '' },
    ],
  },
];

function Workspace(props: Partial<PrototypePreviewProps>) {
  const workspace = useWorkspaceMarks({ change: 'C-004', version: 'v2', locale: 'en' });
  return (
    <PrototypeWorkspace setup={{ consoleUrl: 'https://console.example.test', ...workspace }}>
      <PrototypePreview
        product="Plants"
        app={<iframe title="the app" />}
        device="mobile"
        roles={roles}
        journeys={[{ key: 'order', title: 'Order a plant', steps: 3 }]}
        journey="order"
        ready
        play={{ title: 'Order a plant', step: 1, total: 3, caption: 'Plant', onStep: vi.fn() }}
        {...props}
      />
    </PrototypeWorkspace>
  );
}

/** The device's screen is 390 × 844, drawn at half size from (10, 20). */
function mount(props: Partial<PrototypePreviewProps> = {}, wrap = (n: ReactNode) => n) {
  const isScreen = (el: HTMLElement) => el.hasAttribute('data-workspace-screen');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScreen(this) ? new DOMRect(10, 20, 195, 422) : new DOMRect(0, 0, 400, 600);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScreen(this) ? 390 : 400;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScreen(this) ? 844 : 600;
  });
  render(wrap(<Workspace {...props} />), { wrapper: LoopLocale });
}
const layer = () => document.querySelector('[data-marks-layer]') as HTMLElement;
const hint = () => document.querySelector('[data-mark-hint]')?.textContent;
const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 });

describe('marking in the workspace', () => {
  it('pins a comment from the bar’s tool on the stage’s screen, with the app, device and step', async () => {
    const partAt = vi.fn(async () => ({ name: 'Price', box: { x: 0, y: 0, w: 1, h: 1 } }));
    mount({ partAt });
    expect(hint()).toBe('Using the app');
    expect(layer().getAttribute('data-marks-layer')).toBe('select');
    fireEvent.click(screen.getByRole('button', { name: 'Comment: pin a note on a part (C)' }));
    expect(hint()).toBe('Click a part to pin a comment');
    await act(async () => {
      fireEvent.pointerDown(layer(), at(110, 70));
    });
    // A screen point / zoom: (110 - 10) / 0.5, (70 - 20) / 0.5.
    expect(partAt).toHaveBeenCalledWith(200, 100);
    expect(marks.sheet(key).marks[0]).toMatchObject({
      kind: 'comment',
      part: 'Price',
      view: { width: 390, height: 844 },
      place: { app: 'app', screen: 'Plant', device: 'mobile', journey: 'order', step: 1 },
    });
  });

  it('chooses tools with the keys too, and records a turned tablet', () => {
    mount({ device: 'tablet', orientation: 'landscape' });
    fireEvent.keyDown(window, { key: 'r' });
    expect(hint()).toBe('Drag to mark an area');
    fireEvent.pointerDown(layer(), at(20, 30));
    fireEvent.pointerMove(layer(), at(80, 90));
    fireEvent.pointerUp(layer(), at(80, 90));
    expect(marks.sheet(key).marks[0]?.place).toMatchObject({
      device: 'tablet',
      orientation: 'landscape',
    });
  });

  it('has no marking on the console, and says why in the line above the device', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Comment: pin a note on a part (C)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    expect(hint()).toBe('Marks go on the customer app: the console is not pictured yet');
    expect(layer().getAttribute('data-marks-layer')).toBe('select');
    const comment = screen.getByRole('button', { name: 'Comment: pin a note on a part (C)' });
    expect(comment.hasAttribute('disabled')).toBe(true);
    // Back on the customer app, the tool chosen is the tool again.
    fireEvent.click(screen.getByRole('button', { name: 'Customer app' }));
    expect(hint()).toBe('Click a part to pin a comment');
  });

  it('shows a listed mark’s app, device and step again', () => {
    const onShow = vi.fn();
    mount({ onShow });
    const place = {
      app: 'app' as const,
      screen: 'Basket',
      device: 'tablet' as const,
      orientation: 'landscape' as const,
      journey: 'order',
      step: 2,
    };
    const id = marks.add(key, { kind: 'area', note: '', place, view: { width: 1, height: 1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    act(() => marks.show(key, id as number));
    expect(onShow).toHaveBeenCalledWith(place);
    expect(hint()).toBe('Using the app');
  });

  it('counts the marks waiting in the phone-wide foot bar', () => {
    const show = vi.fn();
    mount({}, (n) => (
      <StudioPaneContext.Provider value={show}>
        <PrototypeFrameNarrow value>{n}</PrototypeFrameNarrow>
      </StudioPaneContext.Provider>
    ));
    const place = { app: 'app' as const, screen: 'Plant', device: 'mobile' as const };
    act(() => {
      marks.add(key, { kind: 'area', note: '', place, view: { width: 1, height: 1 } });
      marks.add(key, { kind: 'draw', note: '', place, view: { width: 1, height: 1 } });
    });
    const foot = within(document.querySelector('[data-workspace-foot]') as HTMLElement);
    fireEvent.click(foot.getByRole('button', { name: 'Changes: 2 marks' }));
    expect(show).toHaveBeenCalledWith('agent');
  });

  it('lets the console’s hint wrap, and the keys do nothing there', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    const chip = document.querySelector('[data-mark-hint] > span') as HTMLElement;
    expect(chip.style.whiteSpace).toBe('normal');
    fireEvent.keyDown(window, { key: 'c' });
    fireEvent.click(screen.getByRole('button', { name: 'Customer app' }));
    expect(hint()).toBe('Using the app');
  });

  it('leaves Escape to an open dialog, or to what already took it', () => {
    mount();
    fireEvent.keyDown(window, { key: 'r' });
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(hint()).toBe('Drag to mark an area');
    dialog.remove();
    const taken = (event: KeyboardEvent) => event.preventDefault();
    document.body.addEventListener('keydown', taken);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(hint()).toBe('Drag to mark an area');
    document.body.removeEventListener('keydown', taken);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(hint()).toBe('Using the app');
  });

  it('records the step the app shows while a journey it does not play is open in the list', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Not built yet' }));
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.pointerDown(layer(), at(20, 30));
    fireEvent.pointerMove(layer(), at(80, 90));
    fireEvent.pointerUp(layer(), at(80, 90));
    expect(marks.sheet(key).marks[0]?.place).toMatchObject({
      screen: 'Plant',
      journey: 'order',
      step: 1,
    });
  });
});
