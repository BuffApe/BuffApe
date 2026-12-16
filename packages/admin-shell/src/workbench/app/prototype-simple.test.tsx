import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentPanel } from '../studio/frame/AgentPanel.tsx';
import type { TurnMessage } from '../studio/frame/panelControls.ts';
import { PrototypePreview } from '../studio/loop/PrototypePreview.tsx';
import type { StudioActions } from './actions.ts';
import type { SnapshotReply } from './prototype-snapshot.ts';
import { ServedPrototype } from './ServedPrototype.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { openPrototypeDetails } from './test/prototype-details.ts';

function fixture(status?: SnapshotReply['status'], count?: number, fixing = false) {
  const state = loopFacts();
  const record = state.versions?.[0];
  if (!record?.versions[0] || !record.approved) throw new Error('Missing fixture versions');
  record.approved.version = 1;
  const run = vi.fn();
  const approvePrototype = vi.fn(async () => ({ error: 'The snapshot changed.' }));
  const actions = {
    run,
    approvePrototype,
    prototypeHome: async () => false,
    snapshot: async () => ({
      status: status ?? 'idle',
      source: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false },
      problemCount: count,
    }),
  } as unknown as StudioActions;
  const prototypeTurn = fixing
    ? ({ state: 'running', work: 'design', change: 'C-001' } as const)
    : undefined;
  return { state, actions, run, approvePrototype, prototypeTurn };
}

const versionBar = () => screen.getByRole('region', { name: 'Versions and approval' });

describe('the served Prototype step', () => {
  it('shows Approve and the agent, never the save, snapshot and record panels, which wait in Details', async () => {
    const f = fixture();
    f.actions.snapshot = async () => ({
      status: 'idle',
      source: { change: 'C-001', checkout: 'sample', commit: 'b'.repeat(40), dirty: true },
    });
    render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
    const approve = await waitFor(() => {
      const button = within(versionBar()).getByRole('button', { name: 'Approve' });
      expect(button).toHaveProperty('disabled', false);
      return button;
    });
    // What a person sees: no panel title or button of the manual path (the fold hides them).
    for (const words of ['Saved source', 'Take snapshot', 'Record version'])
      expect(screen.queryByRole('heading', { name: words }), words).toBeNull();
    for (const words of ['Take snapshot', 'Record version', 'Save this step'])
      expect(screen.queryByRole('button', { name: words }), words).toBeNull();
    expect(screen.queryByText(/Approval below is for the selected saved version/)).toBeNull();
    // Unsaved files hold nothing: Approve starts the save itself.
    fireEvent.click(approve);
    await waitFor(() =>
      expect(within(versionBar()).getByText("Saving the agent's files…")).toBeTruthy(),
    );
    openPrototypeDetails();
    expect(screen.getByRole('heading', { name: 'Saved source' })).toBeTruthy();
  });

  it('uses the app probe even while the stack is starting or another port is answering', async () => {
    const f = fixture();
    const app = 'http://127.0.0.1:4302';
    f.actions.prototypeHome = async () => true;
    f.state.stack = {
      ...f.state.stack,
      app,
      state: 'starting',
      answers: { app: true, admin: false, api: false },
    };
    const { container, rerender } = render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
    const frame = await waitFor(() => {
      const current = container.querySelector('[data-prototype-home]');
      if (!current) throw new Error('No frame');
      return current;
    });
    fireEvent.load(frame);
    expect(screen.queryByText('Your app is not running')).toBeNull();

    const stack = { ...f.state.stack, state: 'running' as const };
    rerender(
      <ServedPrototype {...f} state={{ ...f.state, stack: { ...stack, appFrame: 'blocked' } }} />,
    );
    expect(
      screen.getByText(
        'The app is running but blocks this page from showing it. Restart the app from the studio.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open app in new tab' }).getAttribute('href')).toBe(
      `${app}/prototype?locale=en&mode=light`,
    );

    const lan = 'http://192.0.2.2:4302';
    rerender(
      <ServedPrototype
        {...f}
        state={{ ...f.state, appUrl: lan, stack: { ...stack, app: lan, appFrame: 'unprobed' } }}
      />,
    );
    await waitFor(() =>
      expect(container.querySelector('[data-prototype-home]')?.getAttribute('src')).toEqual(
        expect.stringMatching(/^http:\/\/192\.0\.2\.2:4302\/prototype\?/),
      ),
    );

    const silent = { ...stack, answers: { app: false, admin: false, api: true } };
    rerender(
      <ServedPrototype {...f} state={{ ...f.state, stack: { ...silent, appFrame: 'unprobed' } }} />,
    );
    expect(screen.getByText('Your app is not running')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open app in new tab' })).toBeNull();
  });

  it('offers Take while the app answered lately, though the page already shows the last probe', async () => {
    const f = fixture();
    f.actions.prototypeHome = async () => true;
    const stack = {
      ...f.state.stack,
      app: 'http://127.0.0.1:4302',
      state: 'running' as const,
      answers: { app: false, admin: true, api: true },
    };
    const state = (appRecent: boolean) => ({ ...f.state, stack: { ...stack, appRecent } });
    const { rerender } = render(<ServedPrototype {...f} state={state(true)} />, {
      wrapper: LoopLocale,
    });
    // What is shown is the probe's own answer; Take follows the kept one.
    expect(await screen.findByText('Your app is not running')).toBeTruthy();
    openPrototypeDetails();
    const take = () => screen.getByRole('button', { name: 'Take snapshot' });
    await waitFor(() => expect(take()).toHaveProperty('disabled', false));
    rerender(<ServedPrototype {...f} state={state(false)} />);
    expect(take()).toHaveProperty('disabled', true);
  });

  it('compares the standing approval with the ready version and uses the same approval action', async () => {
    const f = fixture();
    render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
    const bar = within(versionBar());
    expect(await bar.findByText('v1 approved · v2 ready')).toBeTruthy();
    fireEvent.click(bar.getByRole('button', { name: 'Compare v1 with v2' }));
    expect(f.run).toHaveBeenCalledWith('compare:C-001:1:2');
    expect(screen.getByRole('region', { name: /compare/i })).toBeTruthy();
    fireEvent.click(bar.getByRole('button', { name: 'Approve' }));
    expect(f.approvePrototype).toHaveBeenCalledOnce();
    expect(f.approvePrototype).toHaveBeenCalledWith('C-001', 2);
    expect(await bar.findByText('The snapshot changed.')).toBeTruthy();
  });

  it.each([
    ['running', undefined, false, 'The checks are running.'],
    ['failed', 1, true, 'v2: the agent is fixing 1 problem'],
    ['failed', 1, false, 'The checks found 1 problem.'],
    ['failed', 0, false, 'The checks failed.'],
  ] as const)(
    'reports checks honestly for %s, count %s, fixing %s',
    async (status, count, fixing, text) => {
      const f = fixture(status, count, fixing);
      render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
      const bar = within(versionBar());
      expect(await bar.findByText(text)).toBeTruthy();
      expect(bar.queryByText('v1 approved · v2 ready')).toBeNull();
      const approve = bar.getByRole('button', { name: /Approve/ });
      expect(approve).toHaveProperty('disabled', true);
      if (status === 'failed') {
        expect(approve.textContent).toBe('Approve');
        expect(approve.getAttribute('aria-describedby')).toBe(
          bar.getByText('Approve opens when the problem is fixed.').id,
        );
      } else {
        expect(approve.textContent).toMatch(/Approve.+/);
      }
      fireEvent.click(approve);
      expect(f.approvePrototype).not.toHaveBeenCalled();
    },
  );

  it('keeps the host refusal on the disabled button', async () => {
    const f = fixture();
    if (f.state.versions?.[0]) f.state.versions[0].approvalRefusal = 'The review window closed.';
    render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
    const approve = within(versionBar()).getByRole('button', {
      name: /Approve.*The review window closed\./,
    });
    expect(approve).toHaveProperty('disabled', true);
    await act(async () => fireEvent.click(approve));
    expect(f.approvePrototype).not.toHaveBeenCalled();
  });

  it('shows a first version without making up an approval or a comparison', async () => {
    const f = fixture();
    if (f.state.versions?.[0]) {
      delete f.state.versions[0].approved;
      f.state.versions[0].versions.splice(0, 1);
    }
    render(<ServedPrototype {...f} />, { wrapper: LoopLocale });
    const bar = within(versionBar());
    await waitFor(() => expect(bar.getByText('v2 ready')).toBeTruthy());
    expect(bar.getByRole('button', { name: /Compare/ })).toHaveProperty('disabled', true);
    expect(bar.getByRole('button', { name: 'Approve' })).toHaveProperty('disabled', false);
  });
});

it('keeps Prototype replies readable and folds only the details they carry', () => {
  const messages: TurnMessage[] = [
    {
      from: 'agent',
      text: 'Each note now shows two lines.\n\nScenes: notes-many\nJourneys: first-note',
    },
    { from: 'agent', text: 'I also checked the list.' },
  ];
  const { container } = render(
    <AgentPanel
      simple
      agent={{ name: 'Design agent', about: 'Prototype', messages }}
      where="here"
      onSend={() => {}}
    />,
    { wrapper: LoopLocale },
  );
  expect(screen.getByText('Each note now shows two lines.')).toBeTruthy();
  expect(screen.getByText('I also checked the list.')).toBeTruthy();
  expect(container.querySelectorAll('details')).toHaveLength(1);
  const details = screen.getByText('Details', { selector: 'summary' });
  expect(details.closest('details')?.open).toBe(false);
  fireEvent.click(details);
  expect(container.querySelector('details pre')?.textContent).toContain('Scenes: notes-many');
  expect(screen.getByRole('button', { name: 'Send' }).style.background).toBe('var(--surface-page)');
});

it('uses the journeys, sample choices and step callbacks from the real preview', () => {
  const onPlay = vi.fn();
  const onData = vi.fn();
  const onDevice = vi.fn();
  const onStep = vi.fn();
  render(
    <PrototypePreview
      product="Example"
      app={<p>Sample screen</p>}
      device="mobile"
      roles={[]}
      journeys={[
        { key: 'write', title: 'Write a note', role: 'Member', steps: 3 },
        { key: 'share', title: 'Share a note', role: 'Member', steps: 2 },
      ]}
      journey="write"
      data="full"
      dataStates={['full', 'empty']}
      onPlay={onPlay}
      onData={onData}
      onDevice={onDevice}
      play={{ title: 'Write a note', step: 1, total: 3, caption: 'Write the title', onStep }}
    />,
    { wrapper: LoopLocale },
  );
  const group = within(screen.getByRole('region', { name: 'Member · Customer app' }));
  const journey = group.getByRole('button', { name: /Write a note/ });
  expect(journey.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(journey);
  expect(onPlay).not.toHaveBeenCalled();
  fireEvent.click(group.getByRole('button', { name: /Share a note/ }));
  expect(onPlay).toHaveBeenCalledWith('share');
  // The open journey's steps jump straight to a step.
  fireEvent.click(group.getByRole('button', { name: 'Step 3: Step 3' }));
  expect(onStep).toHaveBeenLastCalledWith(2);

  const data = screen.getByRole('combobox', { name: 'Sample data' });
  expect(Array.from((data as HTMLSelectElement).options, (o) => o.value)).toEqual([
    'full',
    'empty',
  ]);
  fireEvent.change(data, { target: { value: 'empty' } });
  expect(onData).toHaveBeenCalledWith('empty');
  fireEvent.click(screen.getByRole('button', { name: /Tablet/ }));
  expect(onDevice).toHaveBeenCalledWith('tablet');
  const bar = screen.getByRole('region', { name: 'The journey playing' });
  const overlay = within(bar);
  expect(overlay.getByText('Write a note · Step 2 of 3')).toBeTruthy();
  // The step bar is its own row after the device frame, never laid over the app inside it.
  const device = document.querySelector('[data-preview-device]');
  expect(bar.closest('[data-preview-device]')).toBeNull();
  expect(device?.compareDocumentPosition(bar)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(bar.style.position).not.toBe('absolute');
  onStep.mockClear();
  fireEvent.click(overlay.getByRole('button', { name: 'Back' }));
  fireEvent.click(overlay.getByRole('button', { name: 'Next' }));
  expect(onStep.mock.calls).toEqual([[0], [2]]);
});

it.each([[[{ key: 'write', title: 'Write a note', steps: 3 }]], [[]]])(
  'lists what the studio left out of the journeys (%j)',
  (journeys) => {
    render(
      <PrototypePreview
        product="Example"
        app={<p>Sample screen</p>}
        device="mobile"
        roles={[]}
        journeys={journeys}
        left={[
          { reason: 'duplicate', key: 'write' },
          { reason: 'limit', count: 130, limit: 128 },
        ]}
        onPlay={vi.fn()}
      />,
      { wrapper: LoopLocale },
    );
    expect(
      screen.getByText('Journey ‘write’ repeats another journey’s key, so it is left out.'),
    ).toBeTruthy();
    expect(
      screen.getByText('The app listed 130 journeys; the studio shows up to 128.'),
    ).toBeTruthy();
  },
);
