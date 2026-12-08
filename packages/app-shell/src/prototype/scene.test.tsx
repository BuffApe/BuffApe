import { defineScenes } from '@buffcore/config';
import { SCENE_LOOK_ATTR, SCENE_LOOK_CHANGE } from '@buffcore/contracts/prototype';
import { useT } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { act, render, screen, within } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { Appearance, Text } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { SignInView } from '../SignInView.tsx';
import { configureThemes } from '../themes.ts';
import { createScene } from './index.ts';

const views = { SignInView };
const tap = () => {};
const signIn = {
  step: 'password',
  email: 'mia@example.test',
  password: '',
  code: '',
  onEmail: tap,
  onPassword: tap,
  onCode: tap,
  onSubmit: tap,
  onResend: tap,
  onBack: tap,
} as const;
const scenes = defineScenes<{ app: typeof views }>({
  scenes: [
    { key: 'sign-in', title: 'Sign-in', surface: 'app', view: 'SignInView', props: signIn },
    {
      key: 'sign-in-big',
      title: 'Sign-in · scale 1.3',
      surface: 'app',
      scale: 1.3,
      view: 'SignInView',
      props: signIn,
    },
  ],
});

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => vi.mocked(UnistylesRuntime.setTheme).mockClear());

function preview(keys: readonly string[]) {
  return createScene({
    scenes: defineScenes<{ app: typeof views; admin: typeof views }>({
      scenes: [
        { key: 'console', title: 'Console', surface: 'admin', view: 'SignInView', props: signIn },
        ...keys.map((key) => ({
          key,
          title: key,
          surface: 'app' as const,
          view: 'SignInView' as const,
          props: { ...signIn, email: `${key}@example.test` },
        })),
      ],
    }),
    views,
  });
}

describe('an app scene page', () => {
  it('remounts the view for the whole query and applies the next look before marking it', () => {
    const initialUrl = location.href;
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    onTestFinished(() => {
      history.replaceState(null, '', initialUrl);
      scroll.mockRestore();
    });
    history.replaceState(null, '', '/_scene?key=sign-in');
    const Scene = createScene({ scenes, views });
    render(<Scene scene="sign-in" />);
    const html = document.documentElement;
    const input = screen.getByLabelText('Email');
    input.focus();
    expect(html.getAttribute(SCENE_LOOK_ATTR)).toBe('?key=sign-in');
    const show = (query: string) =>
      act(() => {
        history.replaceState(history.state, '', query);
        window.dispatchEvent(new Event(SCENE_LOOK_CHANGE));
      });
    show('?key=sign-in&ignored=1');
    expect(input.isConnected).toBe(false);
    const remounted = screen.getByLabelText('Email');
    expect(remounted).not.toBe(input);
    expect(document.activeElement).toBe(remounted);
    expect(html.getAttribute(SCENE_LOOK_ATTR)).toBe(location.search);
    show('?key=sign-in-big&theme=soft&mode=contrast&locale=ar-XB&scale=1.2');
    expect(UnistylesRuntime.setTheme).toHaveBeenLastCalledWith('soft-contrast');
    expect(UnistylesRuntime.getTheme('soft-contrast').scale).toBe(1.2);
    expect(html.lang).toBe('ar-XB');
    expect(html.dir).toBe('rtl');
    expect(html.getAttribute(SCENE_LOOK_ATTR)).toBe(location.search);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('uses dark tokens in the first commit of a dark scene view', () => {
    const commits: string[] = [];
    const theme = UnistylesRuntime.themeName;
    vi.mocked(UnistylesRuntime.setTheme).mockImplementation((name) => {
      Reflect.set(UnistylesRuntime, 'themeName', name);
    });
    onTestFinished(() => {
      Reflect.set(UnistylesRuntime, 'themeName', theme);
      vi.mocked(UnistylesRuntime.setTheme).mockReset();
    });
    function Probe() {
      const token = UnistylesRuntime.getTheme(UnistylesRuntime.themeName).color['text-strong'];
      useLayoutEffect(() => {
        commits.push(token);
      });
      return <span style={{ color: token }} />;
    }
    const sceneViews = { Probe };
    const Scene = createScene({
      scenes: defineScenes<{ app: typeof sceneViews }>({
        scenes: [{ key: 'ink', title: 'Ink', surface: 'app', view: 'Probe', props: {} }],
      }),
      views: sceneViews,
    });
    render(<Scene scene="ink" mode="dark" />);
    expect(commits).toEqual([themes.neutral.color.dark['text-strong']]);
  });

  it.each([undefined, 'dark', 'system'] as const)('opens with mode %s on a dark device', (mode) => {
    const device = vi.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
    onTestFinished(() => {
      device.mockRestore();
    });
    const Scene = createScene({ scenes, views });
    render(<Scene scene="sign-in" mode={mode} />);
    if (mode === undefined) expect(UnistylesRuntime.setTheme).not.toHaveBeenCalled();
    else expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('neutral-dark');
    if (mode !== 'system') expect(device).not.toHaveBeenCalled();
  });

  describe.each(['', undefined])('preview with key %j', (scene) => {
    it.each([
      [['sign-in', 'design-button', 'home', 'settings', 'notes', 'notes-empty'], 'notes'],
      [['design-button', 'sign-in', 'settings', 'home'], 'home'],
      [['design-button', 'settings', 'sign-in'], 'settings'],
    ] as const)('chooses from %j', (keys, expected) => {
      const Scene = preview(keys);
      render(<Scene scene={scene} />);
      expect(screen.getByLabelText('Email')).toHaveProperty('value', `${expected}@example.test`);
    });

    it.each([['design-button'], []])('refuses when no app scene is left: %j', (...keys) => {
      const Scene = preview(keys);
      expect(() => render(<Scene scene={scene} />)).toThrow(
        'No app scene to preview in prototype/scenes.ts.',
      );
    });
  });

  it('keeps the error for an unknown non-empty key', () => {
    const Scene = preview(['home', 'notes']);
    expect(() => render(<Scene scene="unknown" />)).toThrow(
      'No app scene "unknown" in prototype/scenes.ts.',
    );
  });

  it('shows only the view, with its props, in the asked theme, mode and language', () => {
    const Scene = createScene({ scenes, views });
    render(<Scene scene="sign-in" theme="soft" mode="dark" locale="es" />);
    expect((screen.getByLabelText('Correo electrónico') as HTMLInputElement).value).toBe(
      'mia@example.test',
    );
    expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('soft-dark');
    expect(document.documentElement.lang).toBe('es');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it("shows BuffCore's own strings in a Spanish scene", () => {
    function Missing() {
      const t = useT();
      return <Text>{t('core.errors.notFound')}</Text>;
    }
    const own = defineScenes<{ app: { Missing: typeof Missing } }>({
      scenes: [{ key: 'gone', title: 'Gone', surface: 'app', view: 'Missing', props: {} }],
    });
    const Scene = createScene({ scenes: own, views: { Missing } });
    render(<Scene scene="gone" theme="soft" mode="light" locale="es" />);
    expect(screen.getByText('No lo encontramos.')).toBeTruthy();
  });

  it('falls back to light for a mode the theme lacks, and mirrors in ar-XB', () => {
    const Scene = createScene({ scenes, views });
    render(<Scene scene="sign-in" theme="soft" mode="warm-reading" locale="ar-XB" />);
    expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('soft-light');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it("shows a scene at the person's scale it sets, and the others at 1", () => {
    const Scene = createScene({ scenes, views });
    const designed = UnistylesRuntime.getTheme('neutral-light').fontSize['font-size-title'];
    const { container, rerender } = render(<Scene scene="sign-in-big" />);
    // The top bar's title.
    const fontSize = () => Number.parseFloat(within(container).getByRole('heading').style.fontSize);
    expect(UnistylesRuntime.getTheme('neutral-light').scale).toBe(1.3);
    rerender(<Scene scene="sign-in-big" />); // the stand-in redraws on render; Unistyles at once
    expect(fontSize()).toBeCloseTo(designed * 1.3);
    rerender(<Scene scene="sign-in" />);
    expect(UnistylesRuntime.getTheme('neutral-light').scale).toBe(1);
    rerender(<Scene scene="sign-in" />);
    expect(fontSize()).toBe(designed);
  });

  it('shows a scene at the scale its URL asks for, over its own', () => {
    const Scene = createScene({ scenes, views });
    const designed = UnistylesRuntime.getTheme('neutral-light').fontSize['font-size-title'];
    const scale = () => UnistylesRuntime.getTheme('neutral-light').scale;
    const { container, rerender } = render(<Scene scene="sign-in" scale="1.3" />);
    expect(scale()).toBe(1.3);
    rerender(<Scene scene="sign-in" scale="1.3" />); // the stand-in redraws on render
    const heading = within(container).getByRole('heading');
    expect(Number.parseFloat(heading.style.fontSize)).toBeCloseTo(designed * 1.3);
    rerender(<Scene scene="sign-in-big" scale="1" />);
    expect(scale()).toBe(1);
    // Not a scale: the scene's own.
    rerender(<Scene scene="sign-in-big" scale="big" />);
    expect(scale()).toBe(1.3);
    rerender(<Scene scene="sign-in" />);
    expect(scale()).toBe(1);
  });

  it('refuses a scene whose view it was not given', () => {
    expect(() => createScene({ scenes, views: {} })).toThrow(/"sign-in" \(SignInView\)/);
  });
});
