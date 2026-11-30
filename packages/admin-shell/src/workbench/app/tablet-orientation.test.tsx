import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { DeviceFrame } from '../../components/DeviceFrame.tsx';
import { AppUrl } from '../studio/frame/RealApp.tsx';
import { Canvas } from '../studio/loop/ProtoCanvas.tsx';
import type { ProtoView } from '../studio/loop/protoView.ts';
import { studioActions } from './actions.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(() => vi.unstubAllGlobals());

/** Rotation may only poll: every call except a snapshot read counts, a start or stop included. */
const beyondReads = (calls: ReadonlyArray<readonly unknown[]>) =>
  calls.filter(
    ([path, body]) =>
      !(path === '/api/prototype/snapshot' && (body as { action?: string })?.action === 'read'),
  );
it('counts a snapshot start or stop as more than a read', () => {
  const calls = [
    ['/api/prototype/snapshot', { action: 'read' }],
    ['/api/prototype/snapshot', { action: 'start' }],
    ['/api/prototype/snapshot', { action: 'stop' }],
    ['/api/run', { id: 'snapshot' }],
  ];
  expect(beyondReads(calls)).toEqual(calls.slice(1));
});

describe.each([
  ['en', 'Tablet', 'Portrait', 'Landscape', 'Desktop'],
  ['es', 'Tableta', 'Vertical', 'Horizontal', 'Escritorio'],
])('%s served tablet controls', (locale, tablet, portrait, landscape, desktop) => {
  it('rotates the real frame and remembers orientation across journey, focus and device changes', () => {
    const post = vi.fn(async (_path: string, _body?: unknown) => ({}));
    const state = loopFacts();
    const firstJourney = state.plan?.journeys[0];
    if (!firstJourney) throw new Error('Missing test journey');
    firstJourney.steps = { 'Write a note': ['Open', 'Write', 'Save'] };
    render(
      <LoopLocale locale={locale}>
        <AppUrl url="https://app.example.test">
          <ServedPrototype state={state} actions={studioActions(post)} />
        </AppUrl>
      </LoopLocale>,
    );
    const button = (name: string) => screen.getByRole('button', { name });
    fireEvent.click(button(tablet));
    const frame = document.querySelector('iframe') as HTMLIFrameElement;
    expect([frame.style.width, frame.style.height]).toEqual(['768px', '1024px']);
    const source = frame.src;
    fireEvent.click(button(landscape));
    expect([frame.style.width, frame.style.height]).toEqual(['1024px', '768px']);
    expect(frame.src).toBe(source);
    const next = locale === 'en' ? 'Next step' : 'Siguiente paso';
    fireEvent.click(button(next));
    const currentStep = document.querySelector('[aria-current="step"]')?.textContent;
    const journey = screen.getByRole('combobox', {
      name: locale === 'en' ? 'Journey' : 'Recorrido',
    }) as HTMLSelectElement;
    fireEvent.change(journey, { target: { value: journey.options[0]?.value } });
    expect(button(landscape).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button(next));
    expect(document.querySelector('[aria-current="step"]')?.textContent).toBe(currentStep);
    fireEvent.click(screen.getByRole('tab', { name: locale === 'en' ? 'The app' : 'La app' }));
    fireEvent.click(button(desktop));
    expect(screen.queryByRole('button', { name: landscape })).toBeNull();
    expect(
      screen.getByText(
        locale === 'en'
          ? 'Desktop uses a fixed frame. Your tablet orientation is remembered when you return to tablet.'
          : 'El escritorio usa un marco fijo. Se recuerda la orientación de la tableta cuando vuelves a ella.',
      ),
    ).toBeTruthy();
    fireEvent.click(button(tablet));
    expect(button(landscape).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[aria-current="step"]')?.textContent).toBe(currentStep);
    fireEvent.click(button(portrait));
    expect([frame.style.width, frame.style.height]).toEqual(['768px', '1024px']);
    expect(beyondReads(post.mock.calls)).toEqual([]);
  });
});

describe('real app and console tablet geometry', () => {
  it.each([
    ['phone', 390, 844],
    ['tablet', 820, 1180],
    ['desktop', 1280, 800],
  ] as const)(
    'omitted orientation keeps the %s dimensions and centred placement',
    (device, width, height) => {
      let resize: ResizeObserverCallback | undefined;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: ResizeObserverCallback) {
            resize = callback;
          }
          observe() {}
          disconnect() {}
        },
      );
      render(<DeviceFrame src="about:blank" title="Sample" frame={device} />);
      const frame = document.querySelector('iframe');
      if (!frame?.parentElement) throw new Error('Missing test frame');
      expect([frame.style.width, frame.style.height]).toEqual([`${width}px`, `${height}px`]);
      expect([frame.parentElement.style.width, frame.parentElement.style.height]).toEqual([
        `${width}px`,
        `${height}px`,
      ]);
      expect(frame.parentElement.style.marginInline).toBe('auto');
      expect(frame.style.transformOrigin).toBe('0 0');
      act(() =>
        resize?.([{ contentRect: { width: 288 } } as ResizeObserverEntry], {} as ResizeObserver),
      );
      expect(frame.style.transform).toBe(`scale(${288 / width})`);
      expect(frame.parentElement.style.width).toBe('288px');
      expect(Number.parseFloat(frame.parentElement.style.height)).toBeCloseTo(
        (height * 288) / width,
      );
      expect(frame.parentElement.style.marginInline).toBe('auto');
    },
  );

  it.each(['portrait', 'landscape'] as const)(
    '%s reaches app, console and empty scenes',
    (orientation) => {
      const view: ProtoView = {
        version: 'v1',
        focus: 'both',
        data: 'full',
        step: 1,
        device: 'tablet',
        orientation,
      };
      const draw = (states: boolean) => (
        <LoopLocale>
          <AppUrl url="https://app.example.test">
            <Canvas
              proto={studioSample.proto}
              view={{ ...view, states, data: states ? 'empty' : 'full' }}
            />
          </AppUrl>
        </LoopLocale>
      );
      const page = render(draw(false));
      const size = orientation === 'portrait' ? ['768px', '1024px'] : ['1024px', '768px'];
      const frames = () => [...document.querySelectorAll('iframe')];
      expect(frames().map((f) => [f.style.width, f.style.height])).toEqual([size, size]);
      const source = new URL(frames()[0]?.src ?? '').searchParams.get('key');
      expect(source).toBe(studioSample.proto.stepScenes[1]);
      page.rerender(draw(true));
      expect(frames().map((f) => [f.style.width, f.style.height])).toEqual([size, size]);
      expect(new URL(frames()[0]?.src ?? '').searchParams.get('key')).toBe(
        studioSample.proto.scenes.empty,
      );
    },
  );

  it.each(['portrait', 'landscape'] as const)(
    '%s scales to a 390 px studio without remounting on rotation',
    (orientation) => {
      const disconnected = vi.fn();
      let resize: ResizeObserverCallback | undefined;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: ResizeObserverCallback) {
            resize = callback;
          }
          observe() {}
          disconnect = disconnected;
        },
      );
      const page = render(
        <DeviceFrame src="about:blank" title="Sample" frame="tablet" orientation={orientation} />,
      );
      act(() =>
        resize?.([{ contentRect: { width: 390 } } as ResizeObserverEntry], {} as ResizeObserver),
      );
      const frame = document.querySelector('iframe');
      if (!frame?.parentElement) throw new Error('Missing test frame');
      const width = orientation === 'portrait' ? 768 : 1024;
      const height = orientation === 'portrait' ? 1024 : 768;
      expect(frame.style.transform).toBe(`scale(${390 / width})`);
      expect(frame.parentElement?.style.width).toBe('390px');
      expect(Number.parseFloat(frame.parentElement.style.height)).toBeCloseTo(
        (height * 390) / width,
      );
      page.rerender(
        <DeviceFrame
          src="about:blank"
          title="Sample"
          frame="tablet"
          orientation={orientation === 'portrait' ? 'landscape' : 'portrait'}
        />,
      );
      expect(document.querySelector('iframe')).toBe(frame);
      expect(frame.style.width).toBe(`${height}px`);
      page.unmount();
      expect(disconnected).toHaveBeenCalledOnce();
    },
  );
});
