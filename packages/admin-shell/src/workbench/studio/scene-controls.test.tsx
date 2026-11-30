import { defineScenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { describe, expect, it } from 'vitest';
import { StudioDrawn } from '../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { AdminScene } from '../../prototype/scene.tsx';
import { LoopLocale } from '../app/test/loop-fixture.tsx';
import { studioCatalog } from './i18n/index.ts';
import { StudioLoop } from './loop/StudioLoop.tsx';

describe('drawn handlers preserve the approved controls', () => {
  it('commits the dark selection from the first render of a dark scene', () => {
    const container = document.createElement('div');
    const commits: (string | null | undefined)[] = [];
    const views = { Frame: () => <StudioLoop moment="journeys" sample={studioSample} /> };
    const { scenes } = defineScenes<{ admin: typeof views }>({
      scenes: [{ key: 'frame', title: 'Frame', surface: 'admin', view: 'Frame', props: {} }],
    });
    const html = document.documentElement;
    const previous = html.getAttribute('data-mode');
    html.dataset.mode = 'light';
    try {
      const { unmount } = render(
        <Profiler
          id="studio"
          onRender={() => {
            commits.push(
              container
                .querySelector('button[aria-label="Dark mode"]')
                ?.getAttribute('aria-pressed'),
            );
          }}
        >
          <AdminScene
            scenes={scenes}
            views={views}
            theme={themes.neutral}
            themes={[themes.neutral]}
            catalogs={[studioCatalog]}
            search="?key=frame&mode=dark"
          />
        </Profiler>,
        { container },
      );
      unmount();
      expect(commits[0]).toBe('true');
      expect(commits.every((pressed) => pressed === 'true')).toBe(true);
    } finally {
      if (previous === null) html.removeAttribute('data-mode');
      else html.setAttribute('data-mode', previous);
    }
  });

  it('keeps the journeys choice buttons enabled', () => {
    render(
      <LoopLocale>
        <StudioLoop moment="journeys" sample={studioSample} />
      </LoopLocale>,
    );
    for (const option of studioSample.choices.first.options) {
      expect(screen.getByRole('button', { name: option.label })).toHaveProperty('disabled', false);
    }
    expect(screen.getByRole('button', { name: 'Choose for me' })).toHaveProperty('disabled', false);
  });

  it.each(['proto-v1', 'proto-comment', 'proto-v2', 'approved', 'proto-states'] as const)(
    '%s keeps Record version and the interactive area picker out of the drawing',
    (moment) => {
      render(
        <LoopLocale>
          <StudioLoop moment={moment} sample={studioSample} />
        </LoopLocale>,
      );
      expect(screen.queryByRole('button', { name: 'Record version' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Select an area on this screen' })).toBeNull();
    },
  );

  it('keeps the drawn frame controls enabled', () => {
    const { container } = render(
      <LoopLocale>
        <StudioDrawn />
      </LoopLocale>,
    );
    const header = container.querySelector('header');
    if (!header) throw new Error('Missing frame header');
    const controls = header.querySelectorAll('button, select');
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) expect(control).toHaveProperty('disabled', false);
  });
});
