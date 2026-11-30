import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENE_STATUS } from '../../../prototype/scene-status.ts';
import { protoSample, protoView } from '../../app/prototype.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { usePrototypeUi } from '../../app/usePrototypeUi.ts';
import { AppUrl } from '../frame/RealApp.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { ConsolePreview } from './ConsolePreview.tsx';
import { Canvas } from './ProtoCanvas.tsx';

beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function frame() {
  const iframe = document.querySelector('iframe');
  if (!iframe) throw new Error('Missing console frame');
  return iframe;
}

async function load(iframe: HTMLIFrameElement, url = iframe.src, text = 'Console content') {
  const doc = document.implementation.createHTMLDocument();
  Object.defineProperty(doc, 'URL', { value: url });
  doc.body.textContent = text;
  Object.defineProperty(iframe, 'contentDocument', { configurable: true, value: doc });
  await act(async () => {
    fireEvent.load(iframe);
    if (url === iframe.src && text)
      fireEvent(
        window,
        new MessageEvent('message', {
          data: {
            type: SCENE_STATUS,
            key: new URL(iframe.src).searchParams.get('key'),
            status: 'ready',
          },
          origin: new URL(iframe.src).origin,
          source: iframe.contentWindow,
        }),
      );
  });
}

describe.each(['en', 'es'])('%s served console preview', (locale) => {
  const translator = createI18n({ catalogs: [studioCatalog], locale });
  const t = translator.forLocale(locale);
  const draw = (scene = 'project-console') =>
    render(
      <I18nProvider translator={translator}>
        <ConsolePreview scene={scene} />
      </I18nProvider>,
    );

  it('does not trust ready DOM attributes without the runtime commit message', async () => {
    draw();
    const iframe = frame();
    const doc = document.implementation.createHTMLDocument();
    Object.defineProperty(doc, 'URL', { value: iframe.src });
    doc.body.innerHTML =
      '<div data-prototype-scene-status="ready" data-prototype-scene="project-console">Error page</div>';
    Object.defineProperty(iframe, 'contentDocument', { configurable: true, value: doc });
    await act(async () => {
      fireEvent.load(iframe);
    });
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.loading'));
    expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
  });

  it('waits through an empty initial root until the unchanged scene commits', async () => {
    draw();
    const iframe = frame();
    await load(iframe, iframe.src, '');
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.loading'));
    expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
    await load(iframe);
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.ready'));
    expect(screen.getByRole('button', { name: t('studio.loop.console.open') })).toBeTruthy();
  });

  it('explains the missing served source in console-only, both and data-state canvases', () => {
    for (const view of [{ focus: 'console' as const }, {}, { states: true }]) {
      const sample = protoSample(loopFacts(), 'C-001');
      const result = render(
        <I18nProvider translator={translator}>
          <Canvas proto={sample.proto} view={{ ...protoView(loopFacts(), 'C-001', {}), ...view }} />
        </I18nProvider>,
      );
      expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.missing'));
      expect(screen.getByText(t('studio.loop.console.reason.missing'))).toBeTruthy();
      expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
      expect(document.querySelector('iframe[data-frame="admin"]')).toBeNull();
      result.unmount();
    }
  });

  it('shows loading until the known scene loads, then opens the existing console viewer', async () => {
    draw();
    const iframe = frame();
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.loading'));
    expect(iframe.closest('[hidden]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
    await load(iframe);
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.ready'));
    expect(iframe.closest('[hidden]')).toBeNull();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.console.open') }));
    expect(open).toHaveBeenCalledWith(
      '/prototype?scene=project-console',
      '_blank',
      'noopener,noreferrer',
    );
    open.mockRestore();
  });

  it.each(['error', 'timeout', 'error-page', 'empty', 'blocked', 'http-error', 'network-error'])(
    'never calls %s ready and retries from loading',
    async (failure) => {
      vi.useFakeTimers();
      draw();
      const iframe = frame();
      if (failure === 'http-error') {
        vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response);
        await load(iframe);
      }
      if (failure === 'network-error') {
        vi.mocked(fetch).mockRejectedValueOnce(new Error('Offline'));
        await load(iframe);
      }
      if (failure === 'error') fireEvent.error(iframe);
      if (failure === 'timeout') act(() => vi.advanceTimersByTime(15_000));
      if (failure === 'error-page') await load(iframe, 'about:blank');
      if (failure === 'empty') {
        await load(iframe, iframe.src, '');
        expect(screen.getByRole('status').textContent).toBe(
          t('studio.loop.console.status.loading'),
        );
        act(() => vi.advanceTimersByTime(15_000));
      }
      if (failure === 'blocked') {
        Object.defineProperty(iframe, 'contentDocument', {
          get: () => {
            throw new Error('Blocked');
          },
        });
        fireEvent.load(iframe);
      }
      expect(screen.getByRole('alert').textContent).toBe(
        t('studio.loop.console.status.unreachable'),
      );
      expect(screen.queryByText(t('studio.loop.console.status.ready'))).toBeNull();
      expect(document.querySelector('iframe')).toBeNull();
      expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t('studio.loop.console.retry') }));
      expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.loading'));
      await load(frame());
      expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.ready'));
    },
  );

  it('resets availability when its scene source changes and clears its timer on unmount', async () => {
    vi.useFakeTimers();
    const result = draw();
    await load(frame());
    result.rerender(
      <I18nProvider translator={translator}>
        <ConsolePreview scene="other-console" />
      </I18nProvider>,
    );
    expect(screen.getByRole('status').textContent).toBe(t('studio.loop.console.status.loading'));
    expect(screen.queryByRole('button', { name: t('studio.loop.console.open') })).toBeNull();
    result.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it('switches to the missing console explanation and back without replacing the selected app screen', () => {
  function SelectedApp() {
    const { ui, update } = usePrototypeUi([]);
    const sample = protoSample(loopFacts(), 'C-001', ui);
    return (
      <LoopLocale>
        <AppUrl url="https://app.example.test">
          <button
            type="button"
            onClick={() => update({ screen: 'selected-app', focus: 'patient' })}
          >
            Select
          </button>
          <button type="button" onClick={() => update({ focus: 'console' })}>
            Console
          </button>
          <button type="button" onClick={() => update({ focus: 'patient' })}>
            App
          </button>
          <Canvas proto={sample.proto} view={protoView(loopFacts(), 'C-001', ui)} />
        </AppUrl>
      </LoopLocale>
    );
  }
  render(<SelectedApp />);
  fireEvent.click(screen.getByText('Select'));
  fireEvent.click(screen.getByText('Console'));
  expect(screen.getByText('No console scene yet')).toBeTruthy();
  fireEvent.click(screen.getByText('App'));
  expect(frame().src).toContain('key=selected-app');
});
