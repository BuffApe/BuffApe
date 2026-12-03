// The prototype workspace (0.8.45): the plan's journeys joined to the app's, the two frames that
// keep their places, the tools and the stage marking builds on, rotate, and the phone-wide foot bar.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeFrameNarrow, StudioPaneContext } from '../frame/layout.ts';
import { PrototypePreview, type PrototypePreviewProps } from './PrototypePreview.tsx';
import type { JourneyRole } from './types.ts';
import { PLAY_EVERY } from './WorkspaceSteps.tsx';
import { workspaceGroups } from './workspace-journeys.ts';
import { PrototypeWorkspace, useWorkspaceStage, type WorkspaceSetup } from './workspace-state.tsx';

afterEach(() => vi.useRealTimers());

const roles: JourneyRole[] = [
  {
    role: 'Support',
    where: 'console',
    journeys: [
      { id: 'find', name: 'Find notes', steps: ['Support', 'Pick the account', 'Read'], data: '' },
    ],
  },
  {
    role: 'Member',
    where: 'app',
    journeys: [
      { id: 'J1', name: 'Write a note', steps: ['The list', 'Write'], data: '' },
      { id: 'share', name: 'Share a note', steps: ['Open', 'Share', 'Sent'], data: '' },
      { id: 'later', name: 'Not built yet', steps: ['One', 'Two'], data: '' },
    ],
  },
];
const live = [
  { key: 'write', title: 'Write a note', steps: 3 },
  { key: 'share', title: 'Share it', steps: 3 },
  { key: 'extra', title: 'Only in the app', role: 'Guest', steps: 1 },
];

describe('the workspace’s journeys', () => {
  it('joins the plan’s journeys to the app’s, by key or title, app first, console never played', () => {
    const groups = workspaceGroups(roles, live);
    expect(groups.map((g) => [g.role, g.where])).toEqual([
      ['Member', 'app'],
      ['Guest', 'app'],
      ['Support', 'console'],
    ]);
    const member = groups[0]?.journeys ?? [];
    // By title (the plan's id differs), with the app's longer count and the plan's names kept.
    expect(member[0]).toMatchObject({ id: 'J1', key: 'write', steps: ['The list', 'Write', ''] });
    expect(member[1]).toMatchObject({ id: 'share', key: 'share' });
    expect(member[2]?.key).toBeUndefined();
    expect(groups[1]?.journeys[0]).toMatchObject({
      id: 'extra',
      key: 'extra',
      name: 'Only in the app',
    });
    expect(groups[2]?.journeys[0]?.key).toBeUndefined();
  });

  it('matches by key across every row before any title, and never gives one app journey two rows', () => {
    const plan = (journeys: [string, string][]): JourneyRole[] => [
      {
        role: 'Member',
        where: 'app',
        journeys: journeys.map(([id, name]) => ({ id, name, steps: [], data: '' })),
      },
    ];
    const app = [
      { key: 'write', title: 'Write a note', steps: 2 },
      { key: 'draft', title: 'Write a note', steps: 2 },
    ];
    // The first row's title is the app's "write", but a later row holds that key: the key wins.
    const keyed = workspaceGroups(
      plan([
        ['J1', 'Write a note'],
        ['write', 'Write'],
      ]),
      app,
    )[0];
    expect(keyed?.journeys.map((j) => j.key)).toEqual(['draft', 'write']);
    // Two rows with one title: each takes its own app journey, and a third takes none.
    const same = plan([
      ['a', 'Write a note'],
      ['b', 'Write a note'],
      ['c', 'Write a note'],
    ]);
    const rows = workspaceGroups(same, app)[0]?.journeys ?? [];
    expect(rows.map((j) => j.key)).toEqual(['write', 'draft', undefined]);
  });
});

function Probe() {
  const stage = useWorkspaceStage();
  return (
    <output data-probe>
      {stage?.tool}:{stage?.app}:{String(stage?.screen?.hasAttribute('data-workspace-screen'))}
    </output>
  );
}

function draw(
  over: Partial<PrototypePreviewProps> = {},
  setup: WorkspaceSetup = {},
  wrap?: (n: ReactNode) => ReactNode,
) {
  const props: PrototypePreviewProps = {
    product: 'Notes',
    app: <iframe title="the app" data-test-app src="https://app.example.test/" />,
    device: 'desktop',
    roles,
    journeys: live,
    ready: true,
    onPlay: vi.fn(),
    ...over,
  };
  const full = { consoleUrl: 'https://console.example.test', overlay: <Probe />, ...setup };
  const page = (shown: PrototypePreviewProps) => {
    const drawn = (
      <PrototypeWorkspace setup={full}>
        <PrototypePreview {...shown} />
      </PrototypeWorkspace>
    );
    return wrap ? wrap(drawn) : drawn;
  };
  const view = render(page(props), { wrapper: LoopLocale });
  return Object.assign(props, {
    redraw: (more: Partial<PrototypePreviewProps>) => view.rerender(page({ ...props, ...more })),
  });
}

const layer = (el: Element | null) => el?.closest('[hidden]');

describe('the two frames', () => {
  it('switches Customer app and Console without reloading either, each keeping its step', () => {
    const onStep = vi.fn();
    draw({
      journey: 'write',
      play: { title: 'Write a note', step: 1, total: 3, caption: '', onStep },
    });
    const app = document.querySelector('[data-test-app]');
    expect(document.querySelector('[data-workspace-console]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    const console = document.querySelector('[data-workspace-console]');
    expect(console?.getAttribute('src')).toContain('https://console.example.test/');
    expect(layer(app)).toBeTruthy();
    // A console journey is followed by hand: its steps move the studio's step, not the console.
    fireEvent.click(screen.getByRole('button', { name: 'Find notes' }));
    expect(screen.getByText('Follow these steps in the console.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Find notes · Step 2 of 3')).toBeTruthy();
    expect(screen.getByText('Console · Pick the account · Desktop')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Customer app' }));
    expect(layer(app)).toBeNull();
    expect(layer(console)).toBeTruthy();
    expect(screen.getByText('Write a note · Step 2 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    // The same two frames: neither was put back in the page, so neither loaded again.
    expect(document.querySelector('[data-workspace-console]')).toBe(console);
    expect(document.querySelector('[data-test-app]')).toBe(app);
    expect(screen.getByText('Find notes · Step 2 of 3')).toBeTruthy();
    expect(onStep).not.toHaveBeenCalled();
  });

  it('says plainly when the console is not running, and never frames this page’s own site', () => {
    draw({}, { consoleUrl: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    expect(screen.getByText(/The console is not running/)).toBeTruthy();
  });

  it('refuses to frame a console on the studio’s own site', () => {
    draw({}, { consoleUrl: `${location.origin}/admin` });
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    expect(screen.getByText('The console cannot be shown here.')).toBeTruthy();
    expect(document.querySelector('[data-workspace-console]')).toBeNull();
  });

  it('opens a planned journey the app does not play to read, without playing anything', () => {
    const props = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Not built yet' }));
    expect(screen.getByText('The running app does not play this journey yet.')).toBeTruthy();
    expect(props.onPlay).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Write a note' }));
    expect(props.onPlay).toHaveBeenCalledWith('write');
  });
});

describe('the bar', () => {
  it('chooses a tool for what draws over the device, and says what a click does', () => {
    draw();
    expect(document.querySelector('[data-probe]')?.textContent).toBe('select:app:true');
    const comment = screen.getByRole('button', { name: 'Comment: pin a note on a part (C)' });
    fireEvent.click(comment);
    expect(comment.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Click a part to pin a comment')).toBeTruthy();
    expect(document.querySelector('[data-probe]')?.textContent).toBe('comment:app:true');
  });

  it('tells the page a tool it holds, and turns the tablet only on a tablet', () => {
    const onTool = vi.fn();
    const onOrientation = vi.fn();
    draw({ device: 'tablet', onOrientation }, { tool: 'area', onTool });
    expect(screen.getByText('Drag to mark an area')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Draw: mark it freehand (P)' }));
    expect(onTool).toHaveBeenCalledWith('draw');
    fireEvent.click(screen.getByRole('button', { name: 'Turn the tablet' }));
    expect(onOrientation).toHaveBeenCalledWith('landscape');
  });

  it('has no Rotate for a phone or a desktop', () => {
    draw({ device: 'mobile' });
    expect(screen.queryByRole('button', { name: 'Turn the tablet' })).toBeNull();
  });
});

describe('the step bar', () => {
  it('plays the steps one after another and stops at the last', () => {
    vi.useFakeTimers();
    const onStep = vi.fn();
    draw({
      journey: 'write',
      play: { title: 'Write a note', step: 1, total: 3, caption: '', onStep },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Play the steps' }));
    act(() => vi.advanceTimersByTime(PLAY_EVERY));
    expect(onStep).toHaveBeenCalledWith(2);
  });

  it('stops Play on a switch of app, journey or device, and never starts it again by itself', () => {
    vi.useFakeTimers();
    const onStep = vi.fn();
    const play = { title: 'Write a note', step: 0, total: 3, caption: '', onStep };
    const view = draw({ journey: 'write', play });
    const start = () => fireEvent.click(screen.getByRole('button', { name: 'Play the steps' }));
    const wait = () => act(() => vi.advanceTimersByTime(PLAY_EVERY * 2));
    // To the console and back: the app's journey is not played by the console's bar.
    start();
    fireEvent.click(screen.getByRole('button', { name: 'Console' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find notes' }));
    wait();
    expect(screen.getByText('Find notes · Step 1 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Customer app' }));
    wait();
    expect(onStep).not.toHaveBeenCalled();
    // Another journey, then another device.
    start();
    view.redraw({ journey: 'share', play: { ...play, title: 'Share it' } });
    wait();
    expect(onStep).not.toHaveBeenCalled();
    start();
    view.redraw({ journey: 'share', play: { ...play, title: 'Share it' }, device: 'tablet' });
    wait();
    expect(onStep).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play the steps' })).toBeTruthy();
  });
});

describe('a phone-wide studio', () => {
  const narrow = (show: (pane: 'page' | 'agent') => void) => (page: ReactNode) => (
    <StudioPaneContext.Provider value={show}>
      <PrototypeFrameNarrow value>{page}</PrototypeFrameNarrow>
    </StudioPaneContext.Provider>
  );

  it('puts the journeys in a sheet and the changes a tap away in the foot bar', () => {
    const show = vi.fn();
    const onStep = vi.fn();
    const props = draw(
      { journey: 'write', play: { title: 'Write a note', step: 0, total: 3, caption: '', onStep } },
      { changes: 3 },
      narrow(show),
    );
    expect(screen.queryByRole('complementary')).toBeNull();
    const foot = within(document.querySelector('[data-workspace-foot]') as HTMLElement);
    expect(foot.getByText('Step 1 of 3')).toBeTruthy();
    fireEvent.click(foot.getByRole('button', { name: 'Next' }));
    expect(onStep).toHaveBeenCalledWith(1);
    fireEvent.click(foot.getByRole('button', { name: 'Changes: 3 marks' }));
    expect(show).toHaveBeenCalledWith('agent');
    fireEvent.click(foot.getByRole('button', { name: 'Journeys' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Journeys and screens' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Share a note' }));
    expect(props.onPlay).toHaveBeenCalledWith('share');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the device choice as icons, draws a tablet in its bezel, and says tap on touch', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const onDevice = vi.fn();
      const view = draw({ device: 'mobile', onDevice }, {}, narrow(vi.fn()));
      expect(
        document.querySelector('[data-preview-device]')?.getAttribute('data-preview-device'),
      ).toBe('unframed');
      fireEvent.click(screen.getByRole('button', { name: 'Tablet' }));
      expect(onDevice).toHaveBeenCalledWith('tablet');
      view.redraw({ device: 'tablet' });
      expect(
        document.querySelector('[data-preview-device]')?.getAttribute('data-preview-device'),
      ).toBe('tablet');
      expect(screen.getByRole('button', { name: 'Turn the tablet' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Comment: pin a note on a part (C)' }));
      expect(screen.getByText('Tap a part to pin a comment')).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
