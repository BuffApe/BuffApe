import { act, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode, useLayoutEffect } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { createPrototype } from './create.tsx';
import { ReadySignal } from './SceneSignal.tsx';
import { SCENE_STATUS } from './scene-status.ts';

afterEach(() => vi.restoreAllMocks());

function draw(
  View: (props: Record<string, unknown>) => ReactNode,
  props: Record<string, unknown> = {},
) {
  const postMessage = vi.fn();
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
  const scenes = {
    scenes: [
      {
        key: 'console',
        title: 'Console',
        surface: 'admin' as const,
        frame: 'admin' as const,
        view: 'Console',
        props,
      },
    ],
    flows: [],
  };
  const before = structuredClone(scenes);
  const Prototype = createPrototype({
    product: { name: 'Fixture', locales: ['en'] },
    scenes,
    views: { Console: View },
  });
  history.replaceState(null, '', '/_scene?key=console');
  return { ...render(<Prototype />), postMessage, Prototype, scenes, before };
}
const message = (status: string) => ({ type: SCENE_STATUS, key: 'console', status });
function Throwing(): never {
  throw new Error('private rendering failure');
}

it('emits only failed when a view throws during its initial layout effect', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  function LayoutFailure() {
    useLayoutEffect(() => {
      throw new Error('private layout failure');
    }, []);
    return <p>Never successfully committed</p>;
  }
  const result = draw(LayoutFailure);
  await act(async () => {
    await new Promise<void>((done) => setTimeout(done, 0));
  });
  expect(screen.getByText('This screen stopped working')).toBeTruthy();
  expect(result.postMessage.mock.calls.map(([data]) => data)).toEqual([message('failed')]);
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
});

it('cancels deferred success when the view unmounts before the deferred task', async () => {
  const result = draw(() => <p>Console content</p>);
  expect(result.postMessage).not.toHaveBeenCalled();
  result.unmount();
  await act(async () => {
    await new Promise<void>((done) => setTimeout(done, 0));
  });
  expect(result.postMessage).not.toHaveBeenCalled();
});

it('cancels pending success when Suspense hides the view before the deferred task', async () => {
  let suspend = false;
  const pending = new Promise<never>(() => {});
  function View() {
    if (suspend) throw pending;
    return <p>Console content</p>;
  }
  const result = draw(View);
  expect(result.postMessage).not.toHaveBeenCalled();
  suspend = true;
  result.rerender(<result.Prototype />);
  await act(async () => {
    await new Promise<void>((done) => setTimeout(done, 0));
  });
  expect(result.postMessage).toHaveBeenCalledWith(message('loading'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
});

it('never advertises a throwing view caught by the runtime boundary as ready', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = draw(Throwing);
  expect(screen.getByText('This screen stopped working')).toBeTruthy();
  expect(result.postMessage).toHaveBeenCalledWith(message('failed'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
});

it('also catches a throwing descendant without committing the sibling success signal', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const result = draw(() => (
    <section>
      <Throwing />
    </section>
  ));
  expect(screen.getByText('This screen stopped working')).toBeTruthy();
  expect(result.postMessage).toHaveBeenCalledWith(message('failed'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
});

it('keeps the runtime Suspense fallback loading and signals only after the view commits', async () => {
  let done = false;
  let resolve: () => void = () => {};
  const pending = new Promise<void>((finish) => {
    resolve = finish;
  });
  function Waiting() {
    if (!done) throw pending;
    return <p>Actual console content</p>;
  }
  const result = draw(Waiting);
  expect(screen.queryByText('Actual console content')).toBeNull();
  expect(result.container.querySelector('[data-prototype-pending]')).toBeTruthy();
  expect(result.postMessage).toHaveBeenCalledWith(message('loading'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
  await act(async () => {
    done = true;
    resolve();
  });
  expect(screen.getByText('Actual console content')).toBeTruthy();
  expect(result.container.querySelector('[data-prototype-pending]')).toBeNull();
  await waitFor(() => expect(result.postMessage).toHaveBeenCalledWith(message('ready'), '*'));
  expect(result.container.querySelector(':scope > div')?.innerHTML).toBe(
    '<p>Actual console content</p>',
  );
});

it('keeps a suspended descendant and its sibling signal uncommitted as well', () => {
  const pending = new Promise<never>(() => {});
  function Waiting(): never {
    throw pending;
  }
  const result = draw(() => (
    <section>
      <Waiting />
    </section>
  ));
  expect(result.postMessage).toHaveBeenCalledWith(message('loading'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
});

it('signals ready for an unchanged view without changing its DOM or snapshot scene props', async () => {
  const View = vi.fn((props: Record<string, unknown>) => (
    <p data-existing="true">{String(props.label)}</p>
  ));
  const props = { label: 'An existing scene', nested: { count: 3 } };
  const result = draw(View, props);
  await waitFor(() => expect(result.postMessage).toHaveBeenCalledWith(message('ready'), '*'));
  expect(result.container.querySelector(':scope > div')?.innerHTML).toBe(
    '<p data-existing="true">An existing scene</p>',
  );
  expect(
    result.container.querySelectorAll('[data-prototype-scene], [data-prototype-scene-status]'),
  ).toHaveLength(0);
  expect(View.mock.calls[0]?.[0]).toEqual(props);
  expect(result.scenes).toEqual(result.before);
});

it('withdraws a previous success signal when the runtime Suspense boundary hides the view', async () => {
  let suspend = false;
  let resume: () => void = () => {};
  const pending = new Promise<void>((done) => {
    resume = done;
  });
  function View() {
    if (suspend) throw pending;
    return <p>Console content</p>;
  }
  const result = draw(View);
  await waitFor(() => expect(result.postMessage).toHaveBeenCalledWith(message('ready'), '*'));
  result.postMessage.mockClear();
  suspend = true;
  result.rerender(<result.Prototype />);
  expect(result.postMessage).toHaveBeenCalledWith(message('loading'), '*');
  expect(result.postMessage).not.toHaveBeenCalledWith(message('ready'), '*');
  await act(async () => {
    suspend = false;
    resume();
  });
  await waitFor(() => expect(result.postMessage).toHaveBeenCalledWith(message('ready'), '*'));
});

it('renders no DOM node or snapshot markup for ReadySignal itself', async () => {
  const postMessage = vi.fn();
  vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
  const result = render(<ReadySignal sceneKey="console" search="?key=console" />);
  expect(result.container.childNodes).toHaveLength(0);
  expect(renderToStaticMarkup(<ReadySignal sceneKey="console" search="?key=console" />)).toBe('');
  await waitFor(() => expect(postMessage).toHaveBeenCalledWith(message('ready'), '*'));
});
