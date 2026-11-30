// The generation views on the Content side: Runs in its states, starting a run with or without an
// estimate, a run working, done, queued, cancelled and failed, asking before cancelling, and
// provenance for a generated and a hand-written version. English, Spanish and en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Loading } from '../../components/states.tsx';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import type { ItemQa, Provenance, RunDetail, RunRow } from './generation-types.ts';
import { ProvenanceSheet, type ProvenanceSheetProps } from './ProvenanceSheet.tsx';
import { RunStartSheet, type RunStartSheetProps } from './RunStartSheet.tsx';
import { RunsView, type RunsViewProps } from './RunsView.tsx';
import { RunView, type RunViewProps } from './RunView.tsx';
import { RunAskingCancel, RunsStarting } from './scenes.tsx';

const ANA = '01928c6e-0000-7000-8000-00000000000a';
const GONE = '01928c6e-0000-7000-8000-0000000000ff';
const STARTED = '2026-10-11T09:12:00.000Z';
const noop = () => undefined;
const names = { [ANA]: 'Ana Rivera' };
const kinds = { tip: { label: 'admin.content.field.kind' } };

const qa = (more: Partial<ItemQa> & Pick<ItemQa, 'result'>): ItemQa => ({
  attempts: 1,
  checks: [{ code: 'length' }, { code: 'no_links' }],
  reasons: [],
  costMicro: 5_000,
  ...more,
});
const flaggedQa = qa({
  result: 'flagged',
  attempts: 3,
  checks: [{ code: 'length' }, { code: 'no_links', reason: 'links to a page' }],
  reasons: [
    { attempt: 1, text: 'says notes sync offline' },
    { attempt: 2, text: 'still says so' },
  ],
  costMicro: 18_000,
});

const row: RunRow = {
  id: 'run-1',
  displayId: 'GR-0001',
  kind: 'tip',
  purpose: 'content.generate.tip',
  setTitle: 'Tips November',
  status: 'done',
  itemCount: 3,
  flaggedCount: 1,
  costMicro: 28_000,
  startedBy: ANA,
  startedAt: STARTED,
};
const run: RunDetail = {
  ...row,
  setId: 'set-1',
  setState: 'in_review',
  input: { topic: 'notes' },
  estimateMicro: 30_000,
  endedAt: '2026-10-11T09:16:00.000Z',
  error: null,
  items: [
    { itemId: 'i1', key: 'quick-capture', qa: qa({ result: 'passed' }) },
    {
      itemId: 'i2',
      key: 'title-suggest',
      qa: qa({ result: 'regenerated', attempts: 2, reasons: [{ attempt: 1, text: 'too long' }] }),
    },
    { itemId: 'i3', key: 'offline-notes', qa: flaggedQa },
  ],
};
const working: RunDetail = {
  ...run,
  status: 'running',
  endedAt: null,
  estimateMicro: null,
  items: [
    { itemId: 'i1', key: 'quick-capture', qa: qa({ result: 'passed' }) },
    { itemId: 'i4', key: 'share-edit', qa: qa({ result: 'working', checks: [], costMicro: 0 }) },
    {
      itemId: 'i5',
      key: 'share-stop',
      qa: qa({ result: 'working', attempts: 2, note: 'Shorter, please' }),
    },
  ],
};

/** What the scenes show as written, in every language. */
const data = [
  'Tips November',
  'GR-0001',
  'content.generate.tip',
  'quick-capture',
  'title-suggest',
  'offline-notes',
  'share-edit',
  'share-stop',
  'length',
  'no_links',
  'too long',
  'says notes sync offline',
  'still says so',
  'Shorter, please',
  'Ana Rivera',
  GONE,
  'US$',
  '$',
  formatDateTime('en-XA', STARTED),
  formatDateTime('en-XA', '2026-10-11T09:16:00.000Z'),
];

const runsView = (props: Partial<RunsViewProps> = {}) => (
  <RunsView
    runs={[row, { ...row, id: 'run-2', status: 'failed', flaggedCount: 0, startedBy: GONE }]}
    kinds={kinds}
    names={names}
    onOpen={noop}
    onStart={noop}
    {...props}
  />
);

describe('RunsView', () => {
  it('lists each run: set, ID, status, items with flagged, cost and who started it', () => {
    const onOpen = vi.fn();
    renderIn(runsView({ onOpen }));
    expect(screen.getByRole('heading', { level: 1, name: 'Runs' })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Generation runs' });
    const first = within(table)
      .getAllByText('Tips November')[0]
      ?.closest('[role=row]') as HTMLElement;
    expect(within(first).getByText('GR-0001')).toBeTruthy();
    expect(within(first).getByText('Done')).toBeTruthy();
    expect(within(first).getByText('3 items')).toBeTruthy();
    expect(within(first).getByText(/0\.03/)).toBeTruthy(); // in whole cents
    expect(within(first).getByText('1 flagged')).toBeTruthy();
    expect(within(first).getByText('Ana Rivera')).toBeTruthy();
    expect(within(table).getByText('Failed')).toBeTruthy();
    expect(within(table).getByText(GONE)).toBeTruthy();
    fireEvent.click(first);
    expect(onOpen).toHaveBeenCalledWith('run-1');
  });

  it('starts a run, says when there are none, and shows loading, more, a notice and a sheet', () => {
    const onStart = vi.fn();
    const onMore = vi.fn();
    const { unmount } = renderIn(runsView({ runs: [], onStart, hasMore: true, onMore }));
    expect(screen.getByText(/No runs yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start a run' }));
    expect(onStart).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(onMore).toHaveBeenCalled();
    unmount();
    renderIn(
      runsView({
        state: <Loading />,
        notice: <p>notice</p>,
        overlay: <div role="dialog" aria-label="asking" />,
      }),
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('notice')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'asking' })).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(runsView(), 'es');
    expect(screen.getByRole('heading', { level: 1, name: 'Ejecuciones' })).toBeTruthy();
    expect(screen.getAllByText('3 elementos').length).toBe(2);
    expect(screen.getByText('1 marcado')).toBeTruthy();
    unmount();
    const { container } = renderIn(runsView(), 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});

const sheet = (props: Partial<RunStartSheetProps> = {}) => (
  <RunStartSheet
    runKinds={[{ kind: 'tip', purpose: 'content.generate.tip' }]}
    kinds={kinds}
    value={{ kind: 'tip', title: 'Tips December', input: '{"count": 6}' }}
    onChange={noop}
    estimate={{ costMicro: 48_000, seconds: 240, calls: 20 }}
    onCancel={noop}
    onSubmit={noop}
    {...props}
  />
);

describe('RunStartSheet', () => {
  it('shows the purpose and the estimate, and starts', () => {
    const onSubmit = vi.fn();
    renderIn(sheet({ onSubmit }));
    const dialog = screen.getByRole('dialog', { name: 'Start a run' });
    expect(within(dialog).getByText('content.generate.tip')).toBeTruthy();
    expect(within(dialog).getByText(/About .*0\.048.* and 4 minutes/)).toBeTruthy();
    expect(within(dialog).getByText(/From 20 recent calls of these purposes\./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start run' }));
    expect(onSubmit).toHaveBeenCalled();
  });

  it('passes each change up, and needs a set title and an input', () => {
    const onChange = vi.fn();
    renderIn(sheet({ onChange, value: { kind: 'tip', title: '', input: '{}' } }));
    expect((screen.getByRole('button', { name: 'Start run' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(screen.getByLabelText('New set'), { target: { value: 'Tips' } });
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'tip', title: 'Tips', input: '{}' });
    fireEvent.change(screen.getByLabelText('Input'), { target: { value: '{"a":1}' } });
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'tip', title: '', input: '{"a":1}' });
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'tip' } });
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('says while it estimates, when there is no estimate, and why the input was refused', () => {
    const { unmount } = renderIn(sheet({ estimate: undefined }));
    expect(screen.getByText('Working out an estimate…')).toBeTruthy();
    unmount();
    renderIn(
      sheet({
        estimate: null,
        problem: {
          message: 'Some fields need changes.',
          issues: [{ path: 'count', message: 'Required' }],
        },
      }),
    );
    expect(screen.getByText('No estimate yet')).toBeTruthy();
    expect(screen.getByText('Some fields need changes.')).toBeTruthy();
    expect(screen.getByText('count')).toBeTruthy();
  });

  it('opens over the runs in a scene; reads in Spanish and en-XA', () => {
    const { unmount } = renderIn(
      <RunsStarting {...runsView().props} sheet={sheet().props} />,
      'es',
    );
    expect(screen.getByRole('dialog', { name: 'Iniciar una ejecución' })).toBeTruthy();
    expect(screen.getByText(/Según 20 llamadas recientes/)).toBeTruthy();
    unmount();
    const { container } = renderIn(sheet({ estimate: null }), 'en-XA');
    expect(plainEnglish(container, [...data, 'Tips December', '{"count": 6}'])).toEqual([]);
  });
});

const runView = (props: Partial<RunViewProps> = {}) => (
  <RunView
    run={run}
    kinds={kinds}
    names={names}
    onBack={noop}
    onOpenItem={noop}
    onOpenSet={noop}
    onOpenReview={noop}
    onCancel={noop}
    {...props}
  />
);
const itemRow = (key: string) =>
  within(screen.getByRole('table', { name: 'The run’s items' }))
    .getByText(key)
    .closest('[role=row]') as HTMLElement;

describe('RunView', () => {
  it('a done run: totals against the estimate, each item with its checks, QA and cost', () => {
    const onOpenItem = vi.fn();
    const onOpenReview = vi.fn();
    const onOpenSet = vi.fn();
    renderIn(runView({ onOpenItem, onOpenReview, onOpenSet }));
    expect(screen.getByRole('heading', { level: 1, name: 'Tips November' })).toBeTruthy();
    expect(screen.getByText('Generation run GR-0001')).toBeTruthy();
    expect(screen.getByText(/Estimated .*0\.03/)).toBeTruthy();
    const flagged = itemRow('offline-notes');
    expect(within(flagged).getByText('Flagged')).toBeTruthy();
    expect(within(flagged).getByText('says notes sync offline')).toBeTruthy();
    expect(within(flagged).getByText('Try 2:')).toBeTruthy();
    expect(within(itemRow('title-suggest')).getByText('Regenerated')).toBeTruthy();
    expect(within(itemRow('quick-capture')).getByText('None')).toBeTruthy();
    fireEvent.click(flagged);
    expect(onOpenItem).toHaveBeenCalledWith('i3');
    expect(screen.getByText('The set is waiting for review in the Inbox.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the review' }));
    expect(onOpenReview).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open set' }));
    expect(onOpenSet).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull();
  });

  it('a done run whose set moved on says where it is now; an item sent back names its new run', () => {
    const onOpenSet = vi.fn();
    const published: RunDetail = {
      ...run,
      setState: 'published',
      items: [
        { itemId: 'i1', key: 'quick-capture', qa: qa({ result: 'passed', costMicro: 200 }) },
        { itemId: 'i3', key: 'offline-notes', qa: flaggedQa, movedTo: 'GR-0002' },
      ],
    };
    renderIn(runView({ run: published, onOpenSet }));
    expect(screen.getByText('The set was published.')).toBeTruthy();
    expect(screen.queryByText(/waiting for review/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the review' })).toBeNull();
    expect(screen.getByText('Published')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Open set' });
    fireEvent.click(buttons[buttons.length - 1] as HTMLElement);
    expect(onOpenSet).toHaveBeenCalled();
    // The item sent back: no checks or tries of its own here, the run that has it now.
    const moved = itemRow('offline-notes');
    expect(within(moved).getByText('Sent back')).toBeTruthy();
    expect(within(moved).getByText(/regenerated by run GR-0002/)).toBeTruthy();
    expect(within(moved).queryByText('Flagged')).toBeNull();
    const totals = screen.getByRole('region', { name: 'This run' });
    const total = (label: string) =>
      within(totals).getByText(label).parentElement?.querySelector('dd')?.textContent;
    expect([total('Passed'), total('Flagged')]).toEqual(['1', '0']);
    // A cost too small for cents still reads as something.
    expect(within(itemRow('quick-capture')).getByText('<$0.01')).toBeTruthy();
    expect(within(moved).getByText('$0.02')).toBeTruthy();
  });

  it('a done run whose set is back in drafting, or regenerating an item, says so', () => {
    const { unmount } = renderIn(runView({ run: { ...run, setState: 'drafting' } }));
    expect(screen.getByText('The set went back to drafting.')).toBeTruthy();
    unmount();
    renderIn(runView({ run: { ...run, setState: 'qa' } }));
    expect(screen.getByText(/The set returns to review after/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open the review' })).toBeTruthy();
  });

  it('a working run: progress, items still working or regenerating, and "Cancel run"', () => {
    const onCancel = vi.fn();
    renderIn(runView({ run: working, onCancel }));
    expect(screen.getByText('1 of 3 items through checks and AI QA.')).toBeTruthy();
    expect(screen.getByText('No estimate')).toBeTruthy();
    expect(within(itemRow('share-edit')).getByText('No code checks')).toBeTruthy();
    expect(within(itemRow('share-stop')).getByText(/Regenerating with your note/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel run' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('a queued, a cancelled and a failed run say so', () => {
    const { unmount } = renderIn(runView({ run: { ...working, status: 'queued', items: [] } }));
    expect(screen.getByText('Waiting for the worker')).toBeTruthy();
    expect(screen.getByText('No items yet.')).toBeTruthy();
    unmount();
    const again = renderIn(runView({ run: { ...run, status: 'cancelled' } }));
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Open the review' })).toBeNull();
    again.unmount();
    renderIn(
      runView({ run: { ...run, status: 'failed', error: 'rate_limited' }, notice: <p>n</p> }),
    );
    expect(screen.getByText('The run stopped')).toBeTruthy();
    expect(screen.getByText('rate_limited')).toBeTruthy();
  });

  it('asks before cancelling: what stops, what stays, the cost so far', () => {
    renderIn(<RunAskingCancel {...runView({ run: working }).props} />);
    const dialog = screen.getByRole('dialog', { name: 'Cancel run GR-0001' });
    expect(within(dialog).getByText(/stops before its next AI call/)).toBeTruthy();
    expect(within(dialog).getByText(/stay in “Tips November”/)).toBeTruthy();
    expect(within(dialog).getByText(/stays in AI › Usage and costs/)).toBeTruthy();
    expect(within(dialog).getByText(/can’t continue/)).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(runView({ run: working }), 'es');
    expect(screen.getByRole('button', { name: 'Cancelar ejecución' })).toBeTruthy();
    unmount();
    const { container } = renderIn(
      <RunAskingCancel {...runView({ run: working }).props} />,
      'en-XA',
    );
    expect(plainEnglish(container, [...data, '"topic": "notes"', '{', '}'])).toEqual([]);
  });
});

const generated: Provenance = {
  key: 'offline-notes',
  versionNo: 1,
  createdBy: ANA,
  createdAt: STARTED,
  editedByHand: true,
  run: { id: 'run-1', displayId: 'GR-0001' },
  profiles: [
    { purpose: 'content.generate.tip', version: 3, provider: 'anthropic', model: 'claude-x' },
    { purpose: 'content.qa', version: 2, provider: 'openai', model: 'gpt-x' },
  ],
  qa: flaggedQa,
  set: { title: 'Tips November', displayId: 'CS-0001' },
  approvedBy: ANA,
  publishedAt: '2026-10-11T15:00:00.000Z',
};
const byHand: Provenance = {
  ...generated,
  editedByHand: false,
  run: null,
  profiles: [],
  qa: null,
  approvedBy: null,
  publishedAt: null,
  set: null,
};
const prov = (props: Partial<ProvenanceSheetProps> = {}) => (
  <ProvenanceSheet
    provenance={generated}
    names={names}
    onOpenRun={noop}
    onClose={noop}
    {...props}
  />
);

describe('ProvenanceSheet', () => {
  it('a generated version: the run, profiles, hand edit, QA and who approved it flagged', () => {
    const onOpenRun = vi.fn();
    renderIn(prov({ onOpenRun }));
    const dialog = screen.getByRole('dialog', {
      name: 'Where “offline-notes” version 1 came from',
    });
    expect(within(dialog).getByText('GR-0001')).toBeTruthy();
    expect(within(dialog).getByText('content.qa')).toBeTruthy();
    expect(within(dialog).getByText(/version 3, anthropic · claude-x/)).toBeTruthy();
    expect(within(dialog).getByText('Yes, after it was generated')).toBeTruthy();
    expect(within(dialog).getByText('Flagged')).toBeTruthy();
    expect(within(dialog).getByText('Tips November · CS-0001')).toBeTruthy();
    expect(within(dialog).getByText(/Ana Rivera approved it flagged/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open the run' }));
    expect(onOpenRun).toHaveBeenCalledWith('run-1');
  });

  it('a version a person wrote: who made it, and no run, profiles or QA', () => {
    renderIn(prov({ provenance: byHand }));
    expect(screen.getByText(/Ana Rivera/)).toBeTruthy();
    expect(screen.queryByText('Edited by hand')).toBeNull();
    expect(screen.queryByText('Profiles')).toBeNull();
    expect(screen.getByText(/Written by a person/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the run' })).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(prov({ provenance: { ...generated, editedByHand: false } }), 'es');
    expect(screen.getByText('Abrir la ejecución')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
    unmount();
    const { container } = renderIn(prov(), 'en-XA');
    expect(
      plainEnglish(container, [
        ...data,
        'content.qa',
        'anthropic',
        'claude-x',
        'openai',
        'gpt-x',
        'CS-0001',
        formatDateTime('en-XA', '2026-10-11T15:00:00.000Z'),
      ]),
    ).toEqual([]);
  });
});
