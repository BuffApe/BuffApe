import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import type { FrameLayout, StudioPage } from '../types.ts';
import { StudioFrame } from './StudioFrame.tsx';

// A desktop's two side panels: the chat panel's width is the person's (dragged or set from the
// keyboard, between a floor and what leaves the page room), and the rail folds to its icons and
// back. Both are remembered; a phone has neither control.
const WIDE = 1440;
const RAIL = 240;
const PANEL = 400;

function frame(layout: FrameLayout = 'wide', page: StudioPage = 'work') {
  const agent = { name: 'Agent', about: 'Work', messages: [] };
  return render(
    <LoopLocale>
      <StudioFrame
        page={page}
        layout={layout}
        product={{ name: 'Example', branch: 'main', agent: { name: 'Agent', line: '' } }}
        level="guide"
        rail={{ form: 'places' }}
        dark={false}
        agent={agent}
        panelOpen
      >
        <h1>Work</h1>
      </StudioFrame>
    </LoopLocale>,
  );
}

const grid = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-studio-pane="agent"]')?.parentElement as HTMLElement;

beforeEach(() => {
  // jsdom lays nothing out: the frame's geometry as a 1440 px desktop draws it.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const pane = this.dataset.studioPane;
    const width =
      pane === 'agent'
        ? PANEL
        : pane === 'loop'
          ? RAIL
          : this.querySelector('[data-studio-pane]')
            ? WIDE
            : 0;
    return { width, height: 900, top: 100, bottom: 140, left: 0, right: width } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the chat panel's width", () => {
  it('moves with the arrow keys between the floor and the room the page keeps', () => {
    const { container } = frame();
    const edge = screen.getByRole('separator', { name: 'Resize the chat panel' });
    expect(edge.tabIndex).toBe(0);
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(grid(container).style.gridTemplateColumns).toContain('clamp(320px, 416px,');
    fireEvent.keyDown(edge, { key: 'ArrowRight', shiftKey: true });
    expect(grid(container).style.gridTemplateColumns).toContain('clamp(320px, 336px,');
    fireEvent.keyDown(edge, { key: 'Home' });
    expect(edge.getAttribute('aria-valuenow')).toBe('320');
    fireEvent.keyDown(edge, { key: 'End' });
    expect(edge.getAttribute('aria-valuenow')).toBe(String(WIDE - RAIL - 480));
    expect(edge.getAttribute('aria-valuemax')).toBe(String(WIDE - RAIL - 480));
    // The page always keeps its room, whatever width was stored.
    expect(grid(container).style.gridTemplateColumns).toContain(
      'calc(100% - var(--width-rail) - 480px)',
    );
  });

  it('follows a drag of its inner edge, is remembered, and goes back to its own on a double-click', () => {
    const first = frame();
    const edge = screen.getByRole('separator', { name: 'Resize the chat panel' });
    fireEvent.pointerDown(edge, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 900, pointerId: 1 });
    fireEvent.pointerUp(edge, { pointerId: 1 });
    expect(grid(first.container).style.gridTemplateColumns).toContain('clamp(320px, 500px,');
    expect(localStorage.getItem('ape.admin.studio.panel.width')).toBe('500');
    first.unmount();
    const again = frame();
    expect(grid(again.container).style.gridTemplateColumns).toContain('clamp(320px, 500px,');
    fireEvent.doubleClick(screen.getByRole('separator', { name: 'Resize the chat panel' }));
    expect(grid(again.container).style.gridTemplateColumns).toContain('var(--width-margin)');
    expect(localStorage.getItem('ape.admin.studio.panel.width')).toBe('');
  });

  it('has no edge on a phone', () => {
    frame('narrow');
    expect(screen.queryByRole('separator', { name: 'Resize the chat panel' })).toBeNull();
  });
});

describe('the rail', () => {
  it('folds to its icons and back, remembered, from a button a keyboard reaches', () => {
    const first = frame();
    const nav = () => screen.getByRole('navigation', { name: 'Your product' });
    const fold = within(nav()).getByRole('button', { name: 'Collapse the side panel' });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    const open = within(nav()).getByRole('button', { name: 'Expand the side panel' });
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(grid(first.container).style.gridTemplateColumns).toContain(
      'var(--width-rail-collapsed)',
    );
    first.unmount();
    frame();
    expect(within(nav()).getByRole('button', { name: 'Expand the side panel' })).toBeTruthy();
  });

  it("says each icon's name beside it on hover and on focus, and Escape puts it away", () => {
    localStorage.setItem('ape.admin.studio.rail', 'icons');
    const { container } = frame();
    const work = within(screen.getByRole('navigation', { name: 'Your product' })).getByRole(
      'button',
      { name: /Work/ },
    );
    fireEvent.focus(work);
    const tip = container.querySelector('[data-rail-tip]');
    expect(tip?.textContent).toMatch(/Work/);
    fireEvent.keyDown(work, { key: 'Escape' });
    expect(container.querySelector('[data-rail-tip]')).toBeNull();
    fireEvent.mouseEnter(work);
    expect(container.querySelector('[data-rail-tip]')).toBeTruthy();
    fireEvent.mouseLeave(work);
    expect(container.querySelector('[data-rail-tip]')).toBeNull();
  });

  it('opens on the Prototype too once the person chose it open, and folds there by itself until then', () => {
    const auto = frame('wide', 'prototype');
    expect(grid(auto.container).style.gridTemplateColumns).toContain('var(--width-rail-collapsed)');
    auto.unmount();
    localStorage.setItem('ape.admin.studio.rail', 'full');
    const chosen = frame('wide', 'prototype');
    expect(grid(chosen.container).style.gridTemplateColumns).not.toContain(
      'var(--width-rail-collapsed)',
    );
  });

  it('has no fold on a phone', () => {
    frame('narrow');
    expect(screen.queryByRole('button', { name: 'Collapse the side panel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expand the side panel' })).toBeNull();
  });
});
