// Sign-up's bot check as the app shows it: Turnstile's script on the web (a fake in its place),
// its widget in a web view on a phone (a fake web view), and nothing in Node.
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBotCheck as native } from './bot-check.native.tsx';
import { useBotCheck as fallback, TURNSTILE_SCRIPT } from './bot-check.ts';
import { useBotCheck as web } from './bot-check.web.tsx';

const CHECK = { kind: 'turnstile' as const, siteKey: 'made-up-site-key' };

const view = vi.hoisted(() => ({
  props: null as null | {
    source: { html: string; baseUrl: string };
    onMessage: (e: { nativeEvent: { data: string } }) => void;
    style: { height: number };
  },
  injected: [] as string[],
}));
vi.mock('react-native-webview', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    WebView: forwardRef((props: never, ref) => {
      view.props = props;
      useImperativeHandle(ref, () => ({
        injectJavaScript: (js: string) => view.injected.push(js),
      }));
      return null;
    }),
  };
});

afterEach(cleanup);

describe('the bot check on the web', () => {
  it('loads Turnstile once, renders its widget, and answers with a fresh token', async () => {
    const widget: Record<string, (answer?: string) => void> = {};
    const turnstile = {
      render: vi.fn((_box: HTMLElement, options: Record<string, unknown>) => {
        Object.assign(widget, options);
        return 'w1';
      }),
      execute: vi.fn(() => widget.callback?.('made-up-token')),
      reset: vi.fn(),
      remove: vi.fn(),
    };
    const { result, unmount } = renderHook(() => web(CHECK, 'http://api.test'));
    render(<div>{result.current.element}</div>);
    const tag = document.head.querySelector(
      `script[src="${TURNSTILE_SCRIPT}"]`,
    ) as HTMLScriptElement;
    expect(tag).toBeTruthy();
    (window as { turnstile?: unknown }).turnstile = turnstile;
    await act(async () => tag.onload?.(new Event('load')));
    // The hook's own box renders the widget.
    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce());
    expect(widget).toMatchObject({ sitekey: 'made-up-site-key', appearance: 'interaction-only' });
    expect(await result.current.answer()).toBe('made-up-token');
    expect(turnstile.reset).toHaveBeenCalledWith('w1');
    unmount();
    expect(turnstile.remove).toHaveBeenCalledWith('w1');
  });

  it('asks nothing when there is no check', async () => {
    const { result } = renderHook(() => web(null, 'http://api.test'));
    expect(result.current.element).toBeNull();
    expect(await result.current.answer()).toBeUndefined();
  });
});

describe('the bot check on a phone', () => {
  it('runs Turnstile in a web view at the API’s address, shown only when it needs a tap', async () => {
    const { result, rerender } = renderHook(() => native(CHECK, 'http://api.test'));
    render(<div>{result.current.element}</div>);
    expect(view.props?.source.baseUrl).toBe('http://api.test');
    expect(view.props?.source.html).toContain('"made-up-site-key"');
    expect(view.props?.style.height).toBe(0);
    const asked = result.current.answer();
    expect(view.injected).toEqual(['run();true;']);
    act(() => view.props?.onMessage({ nativeEvent: { data: '{"answer":"phone-token"}' } }));
    expect(await asked).toBe('phone-token');
    act(() => view.props?.onMessage({ nativeEvent: { data: '{"show":true}' } }));
    rerender();
    render(<div>{result.current.element}</div>);
    expect(view.props?.style.height).toBe(65);
  });

  it('asks nothing when there is no check', async () => {
    const { result } = renderHook(() => native(null, 'http://api.test'));
    expect(result.current.element).toBeNull();
    expect(await result.current.answer()).toBeUndefined();
  });
});

describe('the bot check where there is no widget', () => {
  it('gives no answer', async () => {
    const { result } = renderHook(() => fallback(CHECK, 'http://api.test'));
    expect(result.current.element).toBeNull();
    expect(await result.current.answer()).toBeUndefined();
  });
});
