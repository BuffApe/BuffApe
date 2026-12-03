// The studio's frame: the rail in its two forms, the level control, the real mode, the agent's panel
// and how the three regions sit at each width, English, Spanish and en-XA (no plain English).
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useContext } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { plainEnglish } from '../../../test/helpers.tsx';
import { studioCatalog } from '../i18n/index.ts';
import type { StudioFrameProps } from '../types.ts';
import { StudioPaneContext } from './layout.ts';
import { StudioFrame } from './StudioFrame.tsx';

const props: StudioFrameProps = {
  product: {
    name: 'Notes',
    branch: 'main',
    agent: { name: 'Claude Code', line: 'Codex codes' },
  },
  level: 'guide',
  rail: { form: 'loop', stage: 'plan' },
  page: 'plan',
  dark: false,
  agent: {
    name: 'Claude Code',
    about: 'Plan',
    messages: [
      { from: 'agent', text: 'Three milestones.' },
      { from: 'agent', text: 'A brand needs you.', sealed: true },
    ],
  },
  children: <p>The page</p>,
};

const renderFrame = (over: Partial<StudioFrameProps> = {}, locale = 'en') => {
  const translator = createI18n({
    catalogs: [adminCatalog, studioCatalog],
    pseudo: true,
    locale,
  });
  return render(
    <I18nProvider translator={translator}>
      <StudioFrame {...props} {...over} />
    </I18nProvider>,
  );
};

describe('the rail', () => {
  it('is the loop’s nine steps until the first build, with a seal on the three that are the person’s', () => {
    renderFrame();
    const rail = screen.getByRole('navigation', { name: 'The loop' });
    const steps = within(rail).getAllByRole('listitem');
    expect(steps.filter((s) => within(s).queryByText('Brief'))).toHaveLength(1);
    expect(within(rail).getByRole('button', { name: /Plan/ }).getAttribute('aria-current')).toBe(
      'step',
    );
    // Brand, Prototype and Release; the legend is one line.
    expect(within(rail).getAllByRole('img', { name: 'A person approves this step' })).toHaveLength(
      3,
    );
    expect(within(rail).getByText('Steps a person approves')).toBeTruthy();
    expect(within(rail).queryByText('Always a person')).toBeNull();
  });

  it('marks what is done: Brief is behind Plan, so it is checked and not sealed', () => {
    renderFrame({ rail: { form: 'loop', stage: 'prototype' } });
    const rail = screen.getByRole('navigation', { name: 'The loop' });
    // Brand is done: its seal says it was approved.
    expect(within(rail).getAllByRole('img', { name: 'Approved' })).toHaveLength(1);
    expect(within(rail).getAllByRole('img', { name: 'A person approves this step' })).toHaveLength(
      2,
    );
  });

  it('becomes the product’s places, with counts and Foundations, once building starts', () => {
    renderFrame({
      rail: {
        form: 'places',
        marks: { work: { count: 3 }, issues: { count: 4, hot: true }, release: { meta: '1.0.2' } },
      },
      page: 'work',
    });
    const rail = screen.getByRole('navigation', { name: 'Your product' });
    for (const name of [
      'Work',
      'Issues',
      'Plan',
      'Prototype',
      'Releases',
      'Live',
      'Extensions',
      'Setup',
    ]) {
      expect(within(rail).getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    expect(within(rail).getByText('Foundations')).toBeTruthy();
    for (const name of ['Brief', 'Brand', 'Journeys', 'Structure']) {
      expect(within(rail).getByRole('button', { name })).toBeTruthy();
    }
    expect(within(rail).getByText('3 waiting on you')).toBeTruthy();
    expect(within(rail).getByText('1.0.2')).toBeTruthy();
    // The loop's steps are gone.
    expect(within(rail).queryByText('Step 1')).toBeNull();
    expect(within(rail).queryByText('Milestones, changes, extensions')).toBeNull();
  });

  it('goes where a row says', () => {
    const onGo = vi.fn();
    renderFrame({ onGo });
    fireEvent.click(screen.getByRole('button', { name: 'Claude Code · default' }));
    expect(onGo).toHaveBeenLastCalledWith('agents');
    // This computer's pages are in Settings, not on the rail.
    expect(
      within(screen.getByRole('navigation')).queryByRole('button', { name: 'Test devices' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Test devices' }),
    );
    expect(onGo).toHaveBeenLastCalledWith('devices');
  });
});

describe('the top bar', () => {
  it('says how involved the person is, and changes it', () => {
    const onLevel = vi.fn();
    renderFrame({ onLevel });
    fireEvent.click(screen.getByRole('button', { name: /^Development level: / }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('button', { name: 'You drive' }).getAttribute('aria-pressed'),
    ).toBe('true');
    for (const name of ['Autopilot', 'You drive', 'Review', 'Lead'])
      expect(within(dialog).getByRole('button', { name })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lead' }));
    expect(onLevel).toHaveBeenCalledWith('lead');
  });

  it('shows the mode the page is really in, not a fixed one', () => {
    const { unmount } = renderFrame({ dark: true });
    expect(screen.getByRole('button', { name: 'Dark mode' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    unmount();
    renderFrame({ dark: false });
    expect(screen.getByRole('button', { name: 'Dark mode' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });
});

describe('the agent’s panel and the widths', () => {
  it('sits beside the page when wide, with the rail whole', () => {
    renderFrame({ layout: 'wide' });
    expect(screen.getByRole('complementary', { name: 'Your agent' })).toBeTruthy();
    expect(screen.getByText('Approval needed')).toBeTruthy();
    expect(screen.getByText('About: Plan')).toBeTruthy();
    // Steps are names only: the hint shows just while the agent is writing.
    expect(screen.queryByText('Milestones, changes, extensions')).toBeNull();
    expect(screen.getByRole('button', { name: /Plan/ })).toBeTruthy();
  });

  it('keeps the panel at a laptop’s width and folds the rail to its icons', () => {
    renderFrame({ layout: 'mid' });
    expect(screen.getByRole('complementary', { name: 'Your agent' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'The loop' }).style.width).toBe(
      'var(--width-rail-collapsed)',
    );
    expect(screen.queryByText('Milestones, changes, extensions')).toBeNull();
    // Every row is still reachable, by its name.
    expect(screen.getByRole('button', { name: 'Journeys' })).toBeTruthy();
  });

  it('folds the rail to its icons on the Prototype at full width, to give the device room', () => {
    renderFrame({ layout: 'wide', page: 'prototype', rail: { form: 'loop', stage: 'prototype' } });
    expect(screen.getByRole('navigation', { name: 'The loop' }).style.width).toBe(
      'var(--width-rail-collapsed)',
    );
    cleanup();
    renderFrame({ layout: 'wide' });
    expect(screen.getByRole('navigation', { name: 'The loop' }).style.width).toBe(
      'var(--width-rail)',
    );
  });

  it('lets the page show the agent’s pane on a phone (the Prototype’s Changes)', () => {
    function Changes() {
      const show = useContext(StudioPaneContext);
      return (
        <button type="button" onClick={() => show?.('agent')}>
          Changes
        </button>
      );
    }
    renderFrame({ layout: 'narrow', children: <Changes /> });
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Changes' }));
    expect(screen.getByRole('complementary', { name: 'Your agent' })).toBeTruthy();
  });

  it('makes the three regions tabs on a phone, so the loop and the agent are reachable', () => {
    renderFrame({ layout: 'narrow' });
    expect(screen.getByText('The page')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'The loop' }));
    expect(screen.getByRole('button', { name: /Journeys/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect(screen.getByRole('complementary', { name: 'Your agent' })).toBeTruthy();
    expect(screen.queryByRole('main')).toBeNull();
    expect(screen.getByText('The page').closest('[hidden][inert]')).toBeTruthy();
  });

  it('hides the panel when it is closed', () => {
    renderFrame({ layout: 'wide', panelOpen: false });
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('sends what the person writes', () => {
    const onSend = vi.fn();
    renderFrame({ onSend });
    fireEvent.change(screen.getByLabelText('About: Plan'), { target: { value: 'Add a change' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('Add a change');
  });
});

describe('both languages', () => {
  it('is in Spanish', () => {
    renderFrame({}, 'es');
    expect(screen.getByRole('navigation', { name: 'El ciclo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Nivel de desarrollo/ })).toBeTruthy();
    expect(screen.getByText('Sobre: Plan')).toBeTruthy();
  });

  it('has no plain English under en-XA, the agent’s words and the product’s names aside', () => {
    const { container } = renderFrame({}, 'en-XA');
    expect(
      plainEnglish(container, [
        'Notes',
        'Claude Code',
        'Codex codes',
        'main',
        'The page',
        'Three milestones.',
        'A brand needs you.',
        'Plan',
      ]),
    ).toEqual([]);
  });
});
