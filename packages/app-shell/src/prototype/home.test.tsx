// The prototype home: the states, the journeys, the look switchers and the embedded app. The
// page's store here is a stand-in; the playground and the template pass their own.
import { createI18n } from '@buffcore/i18n';
import { themes } from '@buffcore/tokens';
import { Button, Text } from '@buffcore/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { Appearance } from 'react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import en from '../locales/prototype.en.ts';
import es from '../locales/prototype.es.json' with { type: 'json' };
import { configureThemes, setScale } from '../themes.ts';
import { PrototypeHomeRoute } from './home.tsx';
import { journeyLook } from './home-journey.ts';
import type { PrototypeControls, PrototypeLook } from './home-types.ts';

type Screen = 'one' | 'two';
interface Page {
  screen: Screen;
  count: number;
}
type Action = { type: 'add' } | { type: 'go'; screen: Screen };

const states = [
  { key: 'empty', label: 'test.empty' },
  { key: 'one', label: 'test.one' },
] as const;
const journeys = [
  {
    key: 'j1',
    title: 'test.journey',
    base: 'empty',
    steps: [
      {
        screen: 'one',
        caption: 'test.step.one',
        actions: [{ type: 'add' }, { type: 'go', screen: 'one' }] as Action[],
      },
      {
        screen: 'two',
        caption: 'test.step.two',
        actions: [{ type: 'go', screen: 'two' }] as Action[],
      },
    ],
  },
] as const;

const seed = (state: 'empty' | 'one'): Page =>
  state === 'empty' ? { screen: 'one', count: 0 } : { screen: 'one', count: 1 };

const reduce = (page: Page, action: Action): Page => {
  if (action.type === 'add') return { ...page, count: page.count + 1 };
  if (action.type === 'go') return { ...page, screen: action.screen };
  return page;
};

/** A stand-in for the product's app: the page in words, and its own buttons. */
function Probe({
  page,
  controls,
  dispatch,
}: {
  page: Page;
  controls: PrototypeControls;
  dispatch: (action: Action) => void;
}) {
  return (
    <>
      <Text>{`screen:${page.screen}`}</Text>
      <Text>{`count:${page.count}`}</Text>
      <Button onPress={() => dispatch({ type: 'add' })}>Add</Button>
      <Button onPress={() => controls.setLook({ locale: 'es' })}>Speak Spanish</Button>
    </>
  );
}

const catalog = {
  en: {
    'test.empty': 'Empty',
    'test.one': 'One',
    'test.journey': 'The journey',
    'test.step.one': 'The first step',
    'test.step.two': 'The second step',
  },
  es: {
    'test.empty': 'Vacío',
    'test.one': 'Uno',
    'test.journey': 'El recorrido',
    'test.step.one': 'El primer paso',
    'test.step.two': 'El segundo paso',
  },
};

const renderHome = (props: { embedded?: boolean; look?: Partial<PrototypeLook> } = {}) =>
  render(
    <PrototypeHomeRoute
      product="probe"
      locales={['en', 'es']}
      states={states}
      journeys={journeys}
      start="empty"
      seed={seed}
      reduce={reduce}
      render={(page, controls, dispatch) => (
        <Probe page={page} controls={controls} dispatch={dispatch} />
      )}
      catalogs={[catalog]}
      {...props}
    />,
  );

/** The panel is a column on a wide window; a drawer below it. */
function openPanel() {
  const open = screen.queryByRole('button', { name: /States and journeys|Estados y recorridos/ });
  if (open) fireEvent.click(open);
}

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
beforeEach(() => {
  setScale(1);
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
});

describe('the prototype home', () => {
  it.each([undefined, 'dark', 'system'] as const)('opens with mode %s on a dark device', (mode) => {
    const device = vi.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
    onTestFinished(() => {
      device.mockRestore();
    });
    vi.mocked(UnistylesRuntime.setTheme).mockClear();
    renderHome(mode === undefined ? {} : { look: { mode } });
    expect(new URLSearchParams(location.search).get('mode')).toBe(mode ?? 'light');
    if (mode === undefined) expect(UnistylesRuntime.setTheme).not.toHaveBeenCalled();
    else expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('neutral-dark');
    if (mode !== 'system') expect(device).not.toHaveBeenCalled();
  });

  it('starts from the named state and switches to another', () => {
    renderHome();
    openPanel();
    expect(screen.getByText('screen:one')).toBeTruthy();
    expect(screen.getByText('count:0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'One' }));
    expect(screen.getByText('count:1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('count:2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Speak Spanish' }));
    expect(document.documentElement.lang).toBe('es');
  });

  it('plays a journey step by step, then hands over the page', () => {
    renderHome();
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByText('screen:one')).toBeTruthy();
    expect(screen.getByText('count:1')).toBeTruthy();
    openPanel();
    expect(screen.getByText('The first step')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('screen:two')).toBeTruthy();
    expect(screen.getByText('The second step')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('screen:one')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    expect(screen.queryByText('The first step')).toBeNull();
    expect(screen.getByText('screen:one')).toBeTruthy();
  });

  it('changes display, language and text size', () => {
    vi.mocked(UnistylesRuntime.setTheme).mockClear();
    renderHome();
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(UnistylesRuntime.setTheme).toHaveBeenCalledWith('neutral-dark');
    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(document.documentElement.lang).toBe('es');
    expect(screen.getByText('Controles del prototipo')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /130/ }));
    expect(UnistylesRuntime.getTheme('neutral-light').scale).toBe(1.3);
  });

  it("applies a step's look over the journey's", () => {
    const look = journeyLook(
      { mode: 'light', locale: 'en', scale: 1 },
      {
        key: 'one',
        title: 'test.journey',
        base: 'empty',
        steps: [{ screen: 'one', caption: 'test.step.one', actions: [], look: { locale: 'es' } }],
      },
      0,
    );
    expect(look).toEqual({ mode: 'light', locale: 'es', scale: 1 });
  });

  it('is the app alone when embedded', () => {
    renderHome({ embedded: true });
    expect(screen.getByText('screen:one')).toBeTruthy();
    expect(screen.queryByText('Prototype controls')).toBeNull();
    expect(screen.queryByRole('button', { name: 'States and journeys' })).toBeNull();
  });

  it('has every panel string in Spanish', () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });

  it('translates the panel itself', () => {
    const translator = createI18n({ catalogs: [{ en, es }], locale: 'es' });
    expect(translator.forLocale('es')('shell.prototype.open')).toBe('Estados y recorridos');
  });
});
