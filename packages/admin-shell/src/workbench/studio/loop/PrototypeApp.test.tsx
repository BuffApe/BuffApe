import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  PrototypeTestChannel,
  type PrototypeTestPort,
} from '../../../../../app-shell/test/prototype-channel.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import {
  PreviewChoiceContext,
  PrototypeApp,
  type PrototypeAppProps,
  type SavedPreview,
} from './PrototypeApp.tsx';
import { PrototypeWorkspace } from './workspace-state.tsx';

const base: PrototypeAppProps = {
  url: 'https://app.example.test',
  running: true,
  source: 'present',
  product: 'Notes',
};
beforeAll(() =>
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  }),
);
const mount = (patch: Partial<PrototypeAppProps> = {}, locale = 'en') =>
  render(
    <LoopLocale locale={locale}>
      <PrototypeApp
        {...base}
        {...patch}
        reviewPanel={(ready) => (
          <button type="button" disabled={!ready}>
            Snapshot prerequisite probe
          </button>
        )}
      />
    </LoopLocale>,
  );
function current() {
  const frame = document.querySelector<HTMLIFrameElement>('iframe[data-prototype-home]');
  if (!frame) throw new Error('No frame');
  if (frame.contentWindow && !vi.isMockFunction(frame.contentWindow.postMessage))
    vi.spyOn(frame.contentWindow, 'postMessage').mockImplementation(() => {});
  return frame;
}
function nonce(frame = current()): string {
  const calls = frame.contentWindow ? vi.mocked(frame.contentWindow.postMessage).mock.calls : [];
  const data = calls.at(-1)?.[0];
  return typeof data === 'string' ? JSON.parse(data).document : crypto.randomUUID();
}
const ports = new WeakMap<HTMLIFrameElement, PrototypeTestPort>();
const studioPorts = new WeakMap<HTMLIFrameElement, PrototypeTestPort>();
/** The show messages the studio sent on the frame's private port, in order. */
function shows(frame = current()) {
  return (studioPorts.get(frame)?.postMessage.mock.calls ?? [])
    .map(([data]) => JSON.parse(String(data)))
    .filter((message) => message.type === 'ape:prototype:show');
}
function announce(frame = current(), origin = 'https://app.example.test') {
  const channel = new PrototypeTestChannel();
  ports.set(frame, channel.port1);
  studioPorts.set(frame, channel.port2);
  act(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        origin,
        source: frame.contentWindow,
        ports: [channel.port2 as unknown as MessagePort],
        data: JSON.stringify({
          type: 'ape:prototype:hello',
          version: 2,
          navigation: new URL(frame.src).searchParams.get('apeNav'),
          hello: 'a'.repeat(32),
        }),
      }),
    ),
  );
}
function send(
  patch = {},
  frame = current(),
  source: Window | null = frame.contentWindow,
  origin = 'https://app.example.test',
) {
  const navigation = new URL(frame.src).searchParams.get('apeNav');
  const data = {
    type: 'ape:prototype:reply',
    version: 2,
    navigation,
    document: nonce(frame),
    journeys: [{ key: 'write', title: 'Write a note', steps: 2 }],
    ...patch,
  };
  act(() => {
    const port = ports.get(frame);
    if (source !== frame.contentWindow || origin !== 'https://app.example.test' || !port)
      window.dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify(data), origin, source }),
      );
    else {
      if (data.type === 'ape:prototype:reply')
        port.postMessage(
          JSON.stringify({
            type: 'ape:prototype:player',
            version: 2,
            navigation,
            document: data.document,
          }),
        );
      port.postMessage(JSON.stringify(data));
      if (data.type === 'ape:prototype:reply')
        port.postMessage(
          JSON.stringify({
            type: 'ape:prototype:heartbeat',
            version: 2,
            navigation,
            document: data.document,
            counter: 1,
          }),
        );
    }
  });
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the embedded app attempt', () => {
  const returns = [
    'outage',
    'change',
    'address',
    'missing source',
    'failed source',
    'new session',
  ] as const;
  it.each(returns)(
    'only restores navigation for the same preview and session after %s',
    (reason) => {
      const selection: { current: SavedPreview | undefined } = { current: undefined };
      const view = (props: Partial<PrototypeAppProps> = {}, active = true, session = selection) => (
        <LoopLocale>
          <PreviewChoiceContext value={session}>
            {active && (
              <PrototypeApp
                {...base}
                previewIdentity="notes:C-001"
                {...props}
                preview={{ roles: [] }}
              />
            )}
          </PreviewChoiceContext>
        </LoopLocale>
      );
      const { rerender } = render(view());
      announce();
      send({ preview: ['full'] });
      const ready = () => !!document.querySelector('[data-section="app"][data-app-ready]');
      const loaded = current();
      fireEvent.click(screen.getByRole('button', { name: /^Write a note$/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      // The running app is told each choice; the same document stays, its address unchanged.
      expect(current()).toBe(loaded);
      const previous = new URL(current().src).searchParams;
      expect(previous.has('step')).toBe(false);
      expect(shows(loaded).map(({ journey, step }) => [journey, step])).toEqual([
        ['write', 0],
        ['write', 1],
      ]);

      rerender(view({}, false));
      if (reason === 'outage' || reason === 'missing source' || reason === 'failed source') {
        rerender(view({ source: 'loading' }));
        expect(document.querySelector('iframe[data-prototype-home]')).toBeNull();
      }
      if (reason === 'missing source') {
        rerender(view({ source: 'missing' }));
        expect(document.querySelector('iframe[data-prototype-home]')).toBeNull();
      }
      if (reason === 'failed source') {
        rerender(view({ source: 'failed' }));
        const defaultFrame = current();
        const query = new URL(defaultFrame.src).searchParams;
        expect(query.has('journey')).toBe(false);
        expect(query.has('step')).toBe(false);
        announce();
        send({ preview: ['full'] });
        expect(ready()).toBe(true);
        expect(defaultFrame.getAttribute('aria-hidden')).toBe('false');
        rerender(view({ source: 'failed' }));
        expect(current()).toBe(defaultFrame);
      }
      const replacement =
        reason === 'change'
          ? { previewIdentity: 'notes:C-002' }
          : reason === 'address'
            ? { url: 'https://other.example.test' }
            : {};
      rerender(
        view(replacement, true, reason === 'new session' ? { current: undefined } : selection),
      );
      const restored = new URL(current().src).searchParams;
      expect(restored.get('apeNav')).not.toBe(previous.get('apeNav'));
      const samePreview = reason === 'outage' || reason === 'failed source';
      expect(restored.get('journey')).toBe(samePreview ? 'write' : null);
      expect(restored.get('step')).toBe(samePreview ? '1' : null);
      expect(ready()).toBe(false);
      if (samePreview) {
        announce();
        const stepCaption = { key: 'write', step: 1, text: 'Write the note.' };
        send({ navigation: previous.get('apeNav'), preview: ['full'], stepCaption });
        expect(screen.queryByText(stepCaption.text)).toBeNull();
        send({ preview: ['full'], stepCaption });
        expect(screen.getByText(stepCaption.text)).toBeTruthy();
        expect(ready()).toBe(true);
      }
    },
  );
  const localUrl = 'http://127.0.0.1:4302';
  const refused =
    'The app is running but blocks this page from showing it. Restart the app from the studio.';
  const appTab = 'Open app in new tab';

  function expectLocalTab() {
    const link = screen.getByRole('link', { name: appTab });
    expect(link.getAttribute('href')).toBe(`${localUrl}/prototype?locale=en&mode=light`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  }

  it('shows the framing refusal and opens the standalone local prototype', () => {
    mount({ url: localUrl, frameBlocked: true });
    expect(screen.getByText(refused)).toBeTruthy();
    expect(document.querySelector('[data-prototype-home]')).toBeNull();
    expectLocalTab();
  });

  it.each(['https://app.example.test', 'javascript:alert(1)', 'http://user@127.0.0.1:4302'])(
    'does not link an unsafe or non-local blocked address (%s)',
    (url) => {
      mount({ url, frameBlocked: true });
      expect(screen.getByText(refused)).toBeTruthy();
      expect(screen.queryByRole('link', { name: appTab })).toBeNull();
    },
  );

  it('reports a generic timeout when a slow local frame never loads', () => {
    vi.useFakeTimers();
    mount({ url: localUrl });
    expect(current()).toBeTruthy();
    expect(screen.queryByText(refused)).toBeNull();
    act(() => vi.advanceTimersByTime(11_001));
    act(() => vi.advanceTimersByTime(11_001)); // the as-given retry of a switched address
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    expect(screen.queryByText(refused)).toBeNull();
    expectLocalTab();
  });
  it('frames the switched address first and the address as given when that stays silent', () => {
    vi.useFakeTimers();
    const { rerender } = mount({ url: localUrl });
    expect(current().src).toContain('http://localhost:4302/prototype?');
    announce(current(), 'http://localhost:4302');
    act(() => vi.advanceTimersByTime(10_001));
    const second = current();
    expect(second.src).toContain('http://127.0.0.1:4302/prototype?');
    expect(screen.queryByText('The app did not answer')).toBeNull();
    announce(second, 'http://127.0.0.1:4302');
    send();
    fireEvent.click(screen.getByRole('button', { name: 'Play: Write a note' }));
    expect(current().src).toContain('http://127.0.0.1:4302/prototype?');
    expect(new URL(current().src).searchParams.get('journey')).toBe('write');
    rerender(
      <LoopLocale>
        <PrototypeApp {...base} url="http://127.0.0.1:4303" />
      </LoopLocale>,
    );
    expect(current().src).toContain('http://localhost:4303/prototype?');
  });

  it('does not switch address after an answering frame lapses or an iframe errors', () => {
    vi.useFakeTimers();
    const live = mount({ url: localUrl });
    announce(current(), 'http://localhost:4302');
    send();
    act(() => vi.advanceTimersByTime(10_001));
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    expect(current().src).toContain('http://localhost:4302/prototype?');
    expect(current().style.display).toBe('none');
    live.unmount();
    mount({ url: localUrl });
    fireEvent.error(current());
    expect(document.querySelector('iframe')).toBeNull();
  });
  it.each([`http://127.0.0.1:${location.port}`, `http://localhost:${location.port}`])(
    'never frames the studio page itself, whichever spelling is given or switched to (%s)',
    (url) => {
      mount({ url });
      expect(document.querySelector('[data-prototype-home]')).toBeNull();
      expect(screen.getByText('The app cannot be shown here')).toBeTruthy();
    },
  );

  it('keeps the generic timeout when a local frame loads but never announces itself', () => {
    vi.useFakeTimers();
    mount({ url: localUrl });
    fireEvent.load(current());
    act(() => vi.advanceTimersByTime(11_001));
    act(() => vi.advanceTimersByTime(11_001));
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    expect(screen.queryByText(refused)).toBeNull();
  });

  it('keeps three legacy Play controls across the desktop row', () => {
    const { container } = mount();
    announce();
    send({
      journeys: ['one', 'two', 'three', 'four'].map((key) => ({ key, title: key, steps: 1 })),
    });
    const row = container.querySelector<HTMLElement>('[data-prototype-play-row]');
    expect(row?.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    expect(row?.querySelectorAll('button')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Trouble signing in?' }));
    expect(screen.getByText('The app needs its own tab')).toBeTruthy();
  });
  it('a ready document replaced without a load event loses Play and Snapshot within the liveness bound', () => {
    vi.useFakeTimers();
    mount();
    const frame = current();
    announce(frame);
    send();
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(false);
    Object.defineProperty(frame.contentDocument, 'readyState', {
      configurable: true,
      value: 'interactive',
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.queryByRole('button', { name: /^Play:/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open app in new tab' })).toBeTruthy();
  });
  it('starts a fresh readiness watchdog for a replacement document with the same navigation', () => {
    vi.useFakeTimers();
    mount();
    const frame = current();
    announce(frame);
    send();
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    announce(frame);
    expect(document.querySelector('[data-prototype-home]')).toBe(frame);
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(true);
    act(() => vi.advanceTimersByTime(11_001));
    expect(screen.getByText('The app did not answer')).toBeTruthy();
  });
  it('ignores window replies before hello and resets after Play and restart', () => {
    vi.useFakeTimers();
    const mounted = mount();
    const frame = current();
    Object.defineProperty(frame.contentDocument, 'readyState', {
      configurable: true,
      value: 'interactive',
    });
    send();
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(true);
    Object.defineProperty(frame.contentDocument, 'readyState', {
      configurable: true,
      value: 'complete',
    });
    announce(frame);
    send();
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(false);
    const stale = new URL(frame.src).searchParams.get('apeNav');
    fireEvent.click(screen.getByRole('button', { name: 'Play: Write a note' }));
    send();
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    announce(current());
    send({ navigation: stale });
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    send();
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} running={false} />
      </LoopLocale>,
    );
    act(() => vi.advanceTimersByTime(10_001));
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} />
      </LoopLocale>,
    );
    send();
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    announce(current());
    send({ navigation: stale });
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    send();
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
  });
  it('hello alone enables nothing; current-port proof starts only an existing journey', () => {
    mount();
    const frame = current();
    announce(frame);
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    send({}, frame, {} as Window);
    send({}, frame, frame.contentWindow, 'null');
    expect(
      screen.getByRole('button', { name: 'Snapshot prerequisite probe' }).hasAttribute('disabled'),
    ).toBe(true);
    send();
    const id = new URL(frame.src).searchParams.get('apeNav');
    expect(
      screen.getByRole('link', { name: 'Open app in new tab' }).closest('[data-prototype-header]'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play: Write a note' }));
    expect(new URL(current().src).searchParams.get('journey')).toBe('write');
    expect(new URL(current().src).searchParams.get('apeNav')).not.toBe(id);
    send({}, frame); // An old frame and its id cannot finish the new navigation.
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    announce(current());
    send();
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    send({ journeys: [] }); // Later and out-of-order answers cannot replace the settled answer.
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
  });
  it('frames an app given as 127.0.0.1 at the loopback name of the studio page, and links it as given', () => {
    mount({ url: 'http://127.0.0.1:4302' });
    expect(current().src).toContain('http://localhost:4302/prototype?');
    announce(current(), 'http://localhost:4302');
    send();
    expect(screen.getByRole('link', { name: 'Open app in new tab' }).getAttribute('href')).toBe(
      'http://127.0.0.1:4302/prototype?locale=en&mode=light',
    );
  });
  describe('the sentence names the check that refused the hello', () => {
    const helloFrom = (
      patch: Record<string, unknown> = {},
      origin = 'https://app.example.test',
      ports = 1,
      source?: Window | null,
    ) => {
      const frame = current();
      const channel = new PrototypeTestChannel();
      act(() =>
        window.dispatchEvent(
          new MessageEvent('message', {
            origin,
            source: source === undefined ? frame.contentWindow : source,
            ports: ports ? [channel.port2 as unknown as MessagePort] : [],
            data: JSON.stringify({
              type: 'ape:prototype:hello',
              version: 2,
              navigation: new URL(frame.src).searchParams.get('apeNav'),
              hello: 'a'.repeat(32),
              ...patch,
            }),
          }),
        ),
      );
    };
    it.each([
      [
        'en',
        'origin',
        'The app answered from https://other.example.test; the studio expected https://app.example.test.',
      ],
      [
        'es',
        'origin',
        'La app respondió desde https://other.example.test; el estudio esperaba https://app.example.test.',
      ],
      [
        'en',
        'opaque',
        'The app answered from a page with no address of its own (a sandboxed page); the studio expected https://app.example.test.',
      ],
      [
        'es',
        'opaque',
        'La app respondió desde una página sin dirección propia (una página aislada); el estudio esperaba https://app.example.test.',
      ],
      [
        'en',
        'navigation',
        'The app answered for another page load than this one. Reload the page.',
      ],
      [
        'es',
        'navigation',
        'La app respondió a otra carga de página distinta de esta. Recarga la página.',
      ],
      [
        'en',
        'port',
        'The app’s hello did not bring exactly one reply port, so the studio cannot talk to it.',
      ],
      [
        'es',
        'port',
        'El saludo de la app no trajo exactamente un puerto de respuesta, así que el estudio no puede hablar con ella.',
      ],
      [
        'en',
        'hello',
        'The app’s hello is not in the form this studio expects (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together).',
      ],
      [
        'es',
        'hello',
        'El saludo de la app no tiene la forma que espera este estudio (puede ser de otra versión: actualiza @buffcore/app-shell y @buffcore/admin-shell a la vez).',
      ],
    ])('%s: %s', (locale, check, sentence) => {
      mount({}, locale);
      if (check === 'origin') helloFrom({}, 'https://other.example.test');
      if (check === 'opaque') helloFrom({}, 'null');
      if (check === 'navigation') helloFrom({ navigation: crypto.randomUUID() });
      if (check === 'port') helloFrom({}, undefined, 0);
      if (check === 'hello') helloFrom({ version: 1 });
      expect(screen.getByText(sentence)).toBeTruthy();
      expect(document.querySelector('[data-prototype-home]')).toBeNull();
    });
    it('a hello from another window, or a message that is not a hello, never fails the session', () => {
      mount();
      helloFrom({}, 'https://other.example.test', 1, {} as Window);
      act(() =>
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'https://other.example.test',
            source: current().contentWindow,
            data: JSON.stringify({ type: 'something-else' }),
          }),
        ),
      );
      expect(document.querySelector('[data-prototype-home]')).not.toBeNull();
    });
  });
  describe('a pane hidden while the app was asked', () => {
    const hide = (hidden: boolean) => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    };
    it('waits while hidden, then plays when the app answers once the pane is shown', () => {
      vi.useFakeTimers();
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      mount();
      const frame = current();
      announce(frame);
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.queryByText('The app did not answer')).toBeNull();
      expect(current()).toBe(frame);
      hide(false);
      send();
      expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    });
    it('keeps the frame and accepts its late port reply after being shown', () => {
      vi.useFakeTimers();
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      mount();
      const first = current();
      announce(first);
      hide(false);
      act(() => vi.advanceTimersByTime(10_001));
      const second = current();
      expect(second).toBe(first);
      expect(screen.getByText('The app did not answer')).toBeTruthy();
      send();
      expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    });
    it('keeps a timed-out visible frame through further visibility changes', () => {
      vi.useFakeTimers();
      mount();
      const frame = current();
      announce();
      act(() => vi.advanceTimersByTime(10_001));
      expect(screen.getByText('The app did not answer')).toBeTruthy();
      hide(true);
      hide(false);
      expect(current()).toBe(frame);
      expect(screen.getByText('The app did not answer')).toBeTruthy();
    });
    it('accepts another checked hello on the same frame after successive expiries', () => {
      vi.useFakeTimers();
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      mount();
      const frame = current();
      announce();
      hide(false);
      act(() => vi.advanceTimersByTime(10_001));
      announce(current());
      act(() => vi.advanceTimersByTime(10_001));
      expect(screen.getByText('The app did not answer')).toBeTruthy();
      hide(true);
      hide(false);
      expect(current()).toBe(frame);
      announce(frame);
      send();
      expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    });
  });
  describe('what the studio refuses or leaves out is said in plain words', () => {
    const good = (n: number) => ({ key: `j${n}`, title: `Journey ${n}`, steps: 1 });
    const raw = (data: string) => {
      const frame = current();
      act(() => ports.get(frame)?.postMessage(data));
    };
    it.each([
      [
        'en',
        'A journey has a key the studio cannot use (letters, digits, - and _, up to 80 characters), so it is left out.',
        'The app listed 130 journeys; the studio shows up to 128.',
      ],
      [
        'es',
        'Un recorrido tiene una clave que el estudio no puede usar (letras, dígitos, - y _, hasta 80 caracteres), así que se deja fuera.',
        'La app listó 130 recorridos; el estudio muestra hasta 128.',
      ],
    ])(
      '%s: a bad key and a journey past the limit each show their sentence',
      (locale, key, limit) => {
        mount({}, locale);
        announce();
        send({
          journeys: [
            { ...good(0), key: '../x' },
            ...Array.from({ length: 129 }, (_, n) => good(n)),
          ],
        });
        expect(screen.getByText(key)).toBeTruthy();
        expect(screen.getByText(limit)).toBeTruthy();
        expect(document.querySelectorAll('[data-prototype-play-row] button')).toHaveLength(127);
      },
    );
    it('names a journey without a title and keeps the others playing', () => {
      mount();
      announce();
      send({ journeys: [good(1), { ...good(2), title: '' }] });
      expect(
        screen.getByText(
          'Journey ‘j2’ has no title (or one over 240 characters), so it is left out.',
        ),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Play: Journey 1' })).toBeTruthy();
    });
    it.each([
      ['en', 'The app’s reply is 70,000 characters; the studio accepts up to 65,536.'],
      ['es', 'La respuesta de la app tiene 70.000 caracteres; el estudio acepta hasta 65.536.'],
    ])('%s: a reply over the size limit is refused with its length', (locale, sentence) => {
      mount({}, locale);
      announce();
      raw('x'.repeat(70_000));
      expect(screen.getByText(sentence)).toBeTruthy();
      expect(document.querySelector('[data-prototype-home]')).toBeNull();
    });
    it('a broken envelope is refused whole and points at a release mismatch', () => {
      mount();
      announce();
      send({ version: 0 });
      expect(
        screen.getByText(
          'The app’s reply is not in the shape this studio expects (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together).',
        ),
      ).toBeTruthy();
    });
    it.each([
      [
        'en',
        'The app did not answer (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together). It may still open in its own tab.',
      ],
      [
        'es',
        'La app no respondió (puede ser de otra versión: actualiza @buffcore/app-shell y @buffcore/admin-shell a la vez). Quizá aún se abra en su propia pestaña.',
      ],
    ])('%s: a hello with no reply and no beat says so after the usual wait', (locale, sentence) => {
      vi.useFakeTimers();
      mount({}, locale);
      announce();
      act(() => vi.advanceTimersByTime(10_001));
      expect(screen.getByText(sentence)).toBeTruthy();
    });
  });
  it('times out without trusting window readiness, cancels on stop and starts a fresh attempt after restart', () => {
    vi.useFakeTimers();
    const mounted = mount();
    const old = current();
    act(() => vi.advanceTimersByTime(11_001));
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    send({}, old);
    expect(current()).toBe(old);
    expect(screen.queryByRole('button', { name: /^Play:/ })).toBeNull();
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} running={false} />
      </LoopLocale>,
    );
    expect(screen.getByText('Your app is not running')).toBeTruthy();
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} />
      </LoopLocale>,
    );
    expect(current()).not.toBe(old);
    announce(current());
    send();
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    mounted.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps one workspace as the app starts, stops, is refused or loses its source: the console never reloads', () => {
    const view = (props: Partial<PrototypeAppProps>) => (
      <LoopLocale>
        <PrototypeWorkspace setup={{ consoleUrl: 'https://console.example.test' }}>
          <PrototypeApp {...base} {...props} preview={{ roles: [], device: 'desktop' }} />
        </PrototypeWorkspace>
      </LoopLocale>
    );
    const mounted = render(view({ running: false }));
    expect(screen.getByText('Your app is not running')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    const console = document.querySelector('[data-workspace-console]');
    const stage = document.querySelector('[data-workspace-screen]');
    expect(console).toBeTruthy();
    const same = () => {
      expect(document.querySelector('[data-workspace-console]')).toBe(console);
      expect(document.querySelector('[data-workspace-screen]')).toBe(stage);
    };
    // Starting, running and answering: only the app's slot changes.
    mounted.rerender(view({ running: undefined }));
    same();
    mounted.rerender(view({ running: true }));
    same();
    announce(current());
    send({ preview: ['full'] });
    expect(document.querySelector('[data-section="app"][data-app-ready]')).toBeTruthy();
    same();
    for (const props of [{ frameBlocked: true }, { source: 'missing' as const }, {}]) {
      mounted.rerender(view(props));
      same();
    }
    expect(screen.getByRole('button', { name: 'Console' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
  it('F105: a missed probe while the app answered lately never says "not running"', () => {
    vi.useFakeTimers();
    const mounted = mount();
    act(() => vi.advanceTimersByTime(11_001));
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} running={false} snapshotReady />
      </LoopLocale>,
    );
    expect(screen.queryByText('Your app is not running')).toBeNull();
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    mounted.rerender(
      <LoopLocale>
        <PrototypeApp {...base} running={false} snapshotReady={false} />
      </LoopLocale>,
    );
    expect(screen.getByText('Your app is not running')).toBeTruthy();
    mounted.unmount();
  });
  it('drops readiness on a replacement hello and fails closed on frame errors', () => {
    mount();
    announce(current());
    send();
    announce(current());
    expect(screen.queryByRole('button', { name: 'Play: Write a note' })).toBeNull();
    fireEvent.error(current());
    expect(screen.getByText('The app did not load here')).toBeTruthy();
  });
  it('a new hello rotates the nonce, rejects its stale reply and restarts the deadline', () => {
    vi.useFakeTimers();
    mount();
    const frame = current();
    announce(frame);
    const old = nonce(frame);
    act(() => vi.advanceTimersByTime(9_000));
    announce(frame);
    expect(nonce(frame)).not.toBe(old);
    send({ document: old });
    expect(screen.queryByRole('button', { name: /^Play:/ })).toBeNull();
    act(() => vi.advanceTimersByTime(9_000));
    expect(screen.queryByText('The app did not answer')).toBeNull();
    act(() => vi.advanceTimersByTime(1001));
    expect(screen.getByText('The app did not answer')).toBeTruthy();
  });
  it('unsolicited ready signals neither enable controls nor extend the hello deadline', () => {
    vi.useFakeTimers();
    mount();
    const frame = current();
    const signal = () =>
      act(() =>
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: 'https://app.example.test',
            source: frame.contentWindow,
            data: JSON.stringify({
              type: 'ape:prototype:ready',
              version: 2,
              navigation: new URL(frame.src).searchParams.get('apeNav'),
            }),
          }),
        ),
      );
    signal();
    expect(
      frame.contentWindow && vi.mocked(frame.contentWindow.postMessage).mock.calls,
    ).toHaveLength(0);
    announce(frame);
    const document = nonce(frame);
    act(() => vi.advanceTimersByTime(9_000));
    signal();
    signal();
    expect(nonce(frame)).toBe(document);
    expect(
      frame.contentWindow && vi.mocked(frame.contentWindow.postMessage).mock.calls,
    ).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Play:/ })).toBeNull();
    send();
    signal();
    send({ journeys: [] });
    expect(screen.getByRole('button', { name: 'Play: Write a note' })).toBeTruthy();
    for (let counter = 2; counter <= 5; counter++) {
      act(() => vi.advanceTimersByTime(3_000));
      send({ type: 'ape:prototype:heartbeat', journeys: undefined, counter });
    }
    expect(screen.queryByText('The app did not load here')).toBeNull();
  });
  it.each(['en', 'es'])(
    '%s: empty and absent journeys never offer Play or an empty chooser',
    (locale) => {
      mount({}, locale);
      announce(current());
      send({ journeys: [] });
      expect(
        screen.getByText(
          locale === 'en'
            ? 'No playable journeys yet. You can still try the app yourself.'
            : 'Todavía no hay recorridos para reproducir. Puedes probar la app por tu cuenta.',
        ),
      ).toBeTruthy();
      expect(screen.queryByRole('combobox')).toBeNull();
    },
  );
  it.each([
    [{ running: false }, 'Your app is not running'],
    [{ running: undefined }, 'Loading your app…'],
    [{ source: 'missing' }, 'No prototype app yet'],
    [{ url: location.origin }, 'The app cannot be shown here'],
    [{ url: location.origin.replace('http:', 'https:') }, 'The app cannot be shown here'],
    [{ url: 'javascript:alert(1)' }, 'The app cannot be shown here'],
  ] as const)('unavailable %j has no frame or Play', (patch, text) => {
    mount(patch);
    expect(screen.getByText(text)).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Play:/ })).toBeNull();
  });
  it('opens the existing Dev page and prepares a missing-home request without sending it', () => {
    const dev = vi.fn();
    const f = mount({ running: false, onDev: dev });
    fireEvent.click(screen.getByRole('button', { name: 'Open Dev server' }));
    expect(dev).toHaveBeenCalledOnce();
    f.unmount();
    mount({ source: 'missing' });
    fireEvent.click(screen.getByRole('button', { name: 'Ask the design agent' }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain(
      'Make the prototype home for Notes',
    );
    expect(screen.queryByRole('link', { name: 'Open app in new tab' })).toBeNull();
  });
});
