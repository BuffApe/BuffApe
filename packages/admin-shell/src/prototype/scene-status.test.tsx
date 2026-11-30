import { render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createPrototype } from './create.tsx';
import { SCENE_STATUS } from './scene-status.ts';

afterEach(() => vi.restoreAllMocks());

it.each(['console / café?', 'unknown'])(
  'reports actual rendering for %s rather than an error page',
  async (key) => {
    const postMessage = vi.fn();
    vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
    const known = 'console / café?';
    const Prototype = createPrototype({
      product: { name: 'Fixture', locales: ['en'] },
      scenes: {
        scenes: [
          {
            key: known,
            title: 'Console',
            surface: 'admin',
            frame: 'admin',
            view: 'Console',
            props: {},
          },
        ],
        flows: [],
      },
      views: {
        Console: () => <p>Actual console view</p>,
      },
    });
    history.replaceState(null, '', `/_scene?${new URLSearchParams({ key })}`);
    const result = render(<Prototype />);
    const status = key === known ? 'ready' : 'missing';
    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ type: SCENE_STATUS, key, status }, '*'),
    );
    expect(
      result.container.querySelectorAll('[data-prototype-scene], [data-prototype-scene-status]'),
    ).toHaveLength(0);
    if (key !== known) {
      expect(result.container.textContent).toContain('There is no admin scene called');
      expect(postMessage).not.toHaveBeenCalledWith(
        { type: SCENE_STATUS, key, status: 'ready' },
        '*',
      );
    }
  },
);
