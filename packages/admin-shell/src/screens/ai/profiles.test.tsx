// The AI › Profiles views: the purposes, a purpose's history, a draft (models, choice, limits, a
// provider the class doesn't clear), a replay comparison side by side, and the publish and roll
// back confirms. English, Spanish and en-XA.
import { formatDateTime } from '@buffcore/i18n';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { plainEnglish, renderIn } from '../../test/helpers.tsx';
import { AiProfilesView } from './AiProfilesView.tsx';
import { ProfileDraftView, type ProfileDraftViewProps } from './ProfileDraftView.tsx';
import { ProfileHistoryView, type ProfileHistoryViewProps } from './ProfileHistoryView.tsx';
import type {
  CatalogModel,
  ProfileDraft,
  ProfileVersion,
  PurposeClass,
  ReplayAnswer,
  ReplayComparison,
} from './profile-types.ts';
import { ReplayView, type ReplayViewProps } from './ReplayView.tsx';
import { ProfilePublishAsking, ProfileRollBackAsking } from './scenes.tsx';

const noop = () => undefined;

const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' };
const flash = { provider: 'google-vertex', model: 'gemini-2.5-flash' };
const mini = { provider: 'openai', model: 'gpt-5-mini' };

const authoring: PurposeClass = {
  key: 'authoring',
  providers: ['anthropic', 'google-vertex', 'openai'],
  personal: false,
};
const personal: PurposeClass = {
  key: 'personal',
  providers: ['anthropic', 'google-vertex'],
  personal: true,
};

const limits = { maxOutputTokens: 40, timeoutMs: 4000, dailyCapMicroUsd: 2_000_000 };
const v3: ProfileVersion = {
  version: 3,
  state: 'published',
  candidates: [haiku, flash],
  choose: 'listed',
  instructions: 'v2',
  limits,
  at: '2026-10-08T16:20:00.000Z',
  by: 'Olivia Owner',
};
const v2: ProfileVersion = {
  ...v3,
  version: 2,
  state: 'previous',
  instructions: 'v1',
  limits: { maxOutputTokens: 60, timeoutMs: 5000 },
  at: '2026-10-01T11:02:00.000Z',
};
const v1: ProfileVersion = {
  ...v2,
  version: 1,
  candidates: [haiku],
  at: '2026-09-20T08:00:00.000Z',
  by: null,
};
const v4: ProfileVersion = {
  ...v3,
  version: 4,
  state: 'draft',
  candidates: [haiku, flash, mini],
  choose: 'cheapest',
  at: '2026-10-12T09:14:00.000Z',
};

const catalog: CatalogModel[] = [
  { ...haiku, inputUsdPerM: 1, outputUsdPerM: 5, p50Ms: 540, perCallMicroUsd: 62 },
  { ...flash, inputUsdPerM: 0.3, outputUsdPerM: 2.5, p50Ms: 610, perCallMicroUsd: 24 },
  { ...mini, inputUsdPerM: 0.25, outputUsdPerM: 2, p50Ms: null, perCallMicroUsd: null },
];
const askCatalog = catalog.map((m) =>
  m.provider === 'openai' ? { ...m, problem: 'not_cleared' as const } : m,
);

/** Data shown as written in every language: keys, models, providers, people, payloads. */
const data = [
  'notes.title',
  'notes.ask',
  'content.qa',
  'authoring',
  'personal',
  'claude-haiku-5-5',
  'gemini-2.5-flash',
  'gpt-5-mini',
  'google-vertex',
  'anthropic',
  'openai',
  'Olivia Owner',
  'max_words',
  'v1',
  'v2',
  'ms',
  'USD',
  // What Intl writes in en-XA: the word in a list.
  'and',
];

describe('AiProfilesView', () => {
  const purposes = [
    {
      purpose: 'content.qa',
      class: 'authoring',
      personal: false,
      kind: 'agent' as const,
      hasDraft: false,
      published: { ...v1, version: 1, state: 'published' as const },
    },
    {
      purpose: 'notes.ask',
      class: 'personal',
      personal: true,
      kind: 'stream' as const,
      hasDraft: true,
      published: { ...v3, version: 2, choose: 'fastest' as const },
    },
    {
      purpose: 'notes.title',
      class: 'authoring',
      personal: false,
      kind: 'call' as const,
      hasDraft: false,
      published: v3,
    },
  ];

  it('lists each purpose: kind, class, models in order, choice, version, draft, who and when', () => {
    const onOpen = vi.fn();
    renderIn(<AiProfilesView purposes={purposes} onOpen={onOpen} />);
    const rows = within(screen.getByRole('table', { name: 'AI purposes' })).getAllByRole('row');
    const [qa, ask, title] = rows.slice(1) as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(qa).getByText('Agent')).toBeTruthy();
    expect(within(qa).getByText('The only model')).toBeTruthy();
    expect(within(qa).getByText(/the product’s code/)).toBeTruthy();
    expect(within(ask).getByText('Streamed')).toBeTruthy();
    expect(within(ask).getByText('Personal data')).toBeTruthy();
    expect(within(ask).getByText('The fastest first')).toBeTruthy();
    expect(within(ask).getByText('Draft')).toBeTruthy();
    expect(within(title).getByText('In your order')).toBeTruthy();
    expect(within(title).getByText('1. claude-haiku-5-5')).toBeTruthy();
    expect(within(title).getByText('2. gemini-2.5-flash')).toBeTruthy();
    expect(within(title).getByText('Version 3')).toBeTruthy();
    expect(within(title).getByText(`${formatDateTime('en', v3.at)} by Olivia Owner`)).toBeTruthy();
    expect(within(title).queryByText('Personal data')).toBeNull();
    fireEvent.click(within(title).getByText('One answer'));
    expect(onOpen).toHaveBeenCalledWith('notes.title');
  });

  it('says so when there are no purposes, and shows a state instead of the list', () => {
    const { unmount } = renderIn(<AiProfilesView purposes={[]} onOpen={noop} />);
    expect(screen.getByText(/No AI purposes yet/)).toBeTruthy();
    unmount();
    renderIn(<AiProfilesView purposes={purposes} onOpen={noop} state={<p>Loading</p>} />);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(<AiProfilesView purposes={purposes} onOpen={noop} />, 'es');
    expect(screen.getByRole('table', { name: 'Propósitos de IA' })).toBeTruthy();
    expect(screen.getByText('El más rápido primero')).toBeTruthy();
    unmount();
    const { container } = renderIn(<AiProfilesView purposes={purposes} onOpen={noop} />, 'en-XA');
    const dates = purposes.map((p) => formatDateTime('en-XA', p.published.at));
    expect(plainEnglish(container, [...data, ...dates])).toEqual([]);
  });
});

const historyProps: ProfileHistoryViewProps = {
  purpose: 'notes.title',
  class: authoring,
  kind: 'call',
  versions: [v4, v3, v2, v1],
  onBack: noop,
  onDraft: noop,
  onRollBack: noop,
};

describe('ProfileHistoryView', () => {
  it('lists the versions newest first, each with its state, models, instructions and limits', () => {
    renderIn(<ProfileHistoryView {...historyProps} />);
    const rows = within(screen.getByRole('table', { name: 'Profile versions' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((r) => within(r).getAllByText(/^Version \d$/)[0]?.textContent)).toEqual([
      'Version 4',
      'Version 3',
      'Version 2',
      'Version 1',
    ]);
    const [draft, published, , first] = rows as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(within(draft).getByText('Draft')).toBeTruthy();
    expect(within(draft).getByText('The cheapest first')).toBeTruthy();
    expect(within(draft).getByText(/^Started /)).toBeTruthy();
    expect(within(published).getByText('Published')).toBeTruthy();
    expect(within(published).getByText('Instructions v2')).toBeTruthy();
    expect(within(published).getByText('40 tokens out · 4 s · $2.00 a day')).toBeTruthy();
    expect(within(first).getByText('Earlier')).toBeTruthy();
    expect(within(first).getByText(/by the product’s code/)).toBeTruthy();
  });

  it('shows the class beside it, opens the draft, and offers to roll back to the version before', () => {
    const onDraft = vi.fn();
    const onRollBack = vi.fn();
    renderIn(<ProfileHistoryView {...historyProps} onDraft={onDraft} onRollBack={onRollBack} />);
    const about = screen.getByRole('heading', { name: 'About this purpose' }).closest('section');
    expect(
      within(about as HTMLElement).getByText('anthropic, google-vertex, and openai'),
    ).toBeTruthy();
    expect(within(about as HTMLElement).getByText('No')).toBeTruthy();
    expect(screen.getByText(`Version 3 published ${formatDateTime('en', v3.at)}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open draft version 4' }));
    expect(onDraft).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Roll back to version 2' }));
    expect(onRollBack).toHaveBeenCalled();
  });

  it('offers a new draft when there is none, and no roll back with nothing before', () => {
    renderIn(<ProfileHistoryView {...historyProps} versions={[{ ...v1, state: 'published' }]} />);
    expect(screen.getByRole('button', { name: 'Start a draft' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Roll back/ })).toBeNull();
  });

  it('asks before rolling back: what new calls use, and the undo', () => {
    renderIn(
      <ProfileRollBackAsking
        {...historyProps}
        versions={[{ ...v4, state: 'published' }, { ...v3, state: 'previous' }, v2, v1]}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Roll notes.title back to version 3?' });
    expect(
      within(dialog).getByText(
        'New notes.title calls use version 3: claude-haiku-5-5 and gemini-2.5-flash.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText('Work already running finishes on version 4.')).toBeTruthy();
    expect(within(dialog).getByText(/Version 4 stays in the history/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Roll back to version 3' })).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(<ProfileHistoryView {...historyProps} />, 'es');
    expect(screen.getByRole('table', { name: 'Versiones del perfil' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver a la versión 2' })).toBeTruthy();
    unmount();
    const { container } = renderIn(<ProfileRollBackAsking {...historyProps} />, 'en-XA');
    const dates = [v4, v3, v2, v1].map((v) => formatDateTime('en-XA', v.at));
    expect(plainEnglish(container, [...data, ...dates])).toEqual([]);
  });
});

const ok = (output: string, side: typeof haiku, fromLog: boolean): ReplayAnswer => ({
  status: 'ok',
  output,
  ...side,
  checks: [
    { check: 'max_words', passed: true },
    { check: 'no_quotes', passed: true },
  ],
  costMicroUsd: 60,
  latencyMs: 520,
  fromLog,
});

const comparison: ReplayComparison = {
  purpose: 'notes.title',
  at: '2026-10-12T09:31:00.000Z',
  by: 'Olivia Owner',
  source: { kind: 'logged', count: 3 },
  status: 'done',
  done: 3,
  published: {
    version: 3,
    candidates: [haiku, flash],
    choose: 'listed',
    passed: 3,
    failedChecks: 0,
    errors: 0,
    costMicroUsd: 180,
    p50Ms: 520,
    fromLog: 3,
  },
  draft: {
    version: 4,
    candidates: [haiku, flash, mini],
    choose: 'cheapest',
    passed: 1,
    failedChecks: 1,
    errors: 1,
    costMicroUsd: 70,
    p50Ms: null,
    fromLog: 0,
  },
  cases: [
    {
      id: 'c1',
      input: { body: 'Rice, beans and limes.' },
      published: ok('Groceries', haiku, true),
      draft: ok('Groceries for the week', flash, false),
    },
    {
      id: 'c2',
      input: { body: 'Plan the picnic.' },
      published: ok('Picnic', haiku, true),
      draft: {
        ...ok('A picnic in the park with cake and games for everyone', flash, false),
        status: 'check_failed',
        checks: [
          { check: 'max_words', passed: false },
          { check: 'no_quotes', passed: true },
        ],
      },
    },
    {
      id: 'c3',
      input: { body: 'Train times.' },
      published: ok('Train times', haiku, true),
      draft: { ...ok('', flash, false), status: 'timeout', output: null, checks: [] },
    },
  ],
};

const replayProps: ReplayViewProps = { comparison, onBack: noop, onPublish: noop };

describe('ReplayView', () => {
  it('shows each side in numbers, side by side', () => {
    renderIn(<ReplayView {...replayProps} />);
    const side = (name: RegExp) => {
      const region = screen.getByRole('region', { name });
      return (label: string) =>
        within(region).getByText(label).parentElement?.querySelector('dd')?.textContent;
    };
    const published = side(/^Version 3, published · /);
    expect(published('Passed every check')).toBe('3 of 3');
    expect(published('Cost')).toBe('$0.00018');
    expect(published('Time, p50')).toBe('520 ms');
    const draft = side(/^Version 4, the draft · /);
    expect(draft('Passed every check')).toBe('1 of 3');
    expect(draft('Failed a check')).toBe('1');
    expect(draft('Errors and timeouts')).toBe('1');
    expect(draft('Time, p50')).toBe('None');
    expect(
      screen.getByRole('region', {
        name: 'Version 4, the draft · claude-haiku-5-5, gemini-2.5-flash, and gpt-5-mini · The cheapest first',
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `The last 3 logged calls, run ${formatDateTime('en', comparison.at)} by Olivia Owner. A replay never runs a real tool.`,
      ),
    ).toBeTruthy();
  });

  it('lists each case with both answers: checks failed, from the log, a timeout', () => {
    renderIn(<ReplayView {...replayProps} />);
    const table = screen.getByRole('table', { name: 'Each input with both answers' });
    const [first, long, late] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(within(first as HTMLElement).getByText('body')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('Rice, beans and limes.')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('From the log')).toBeTruthy();
    expect(within(first as HTMLElement).getAllByText('Passed')).toHaveLength(2);
    expect(within(long as HTMLElement).getByText('max_words')).toBeTruthy();
    expect(within(late as HTMLElement).getByText('Timed out')).toBeTruthy();
  });

  it('publishes when compared; while running it shows progress and waits', () => {
    const onPublish = vi.fn();
    const { unmount } = renderIn(<ReplayView {...replayProps} onPublish={onPublish} />);
    expect(
      screen.getByText('The draft passed every check in 1 of 3 cases; version 3 in 3.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish version 4' }));
    expect(onPublish).toHaveBeenCalled();
    unmount();
    const running: ReplayComparison = {
      ...comparison,
      status: 'running',
      done: 1,
      source: { kind: 'testSet', locale: 'en', count: 3 },
      cases: comparison.cases.slice(0, 1).map((c) => ({ ...c, draft: null })),
    };
    renderIn(<ReplayView {...replayProps} comparison={running} />);
    expect(screen.getByRole('meter', { name: 'Cases done' }).getAttribute('aria-valuenow')).toBe(
      '1',
    );
    expect(
      screen.getByText(/carry personal data, so its logged calls are never replayed/),
    ).toBeTruthy();
    expect(screen.getByText(/The English test set, 3 cases/)).toBeTruthy();
    expect(screen.getByText('Waiting to run')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Publish version 4' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('asks before publishing: what new calls use, what finishes on the old one, the undo', () => {
    renderIn(<ProfilePublishAsking {...replayProps} />);
    const dialog = screen.getByRole('dialog', { name: 'Publish version 4 of notes.title?' });
    expect(
      within(dialog).getByText(
        'New notes.title calls use version 4: claude-haiku-5-5, gemini-2.5-flash, and gpt-5-mini.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText('Work already running finishes on version 3.')).toBeTruthy();
    expect(within(dialog).getByText('To undo, roll back to version 3.')).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(<ProfilePublishAsking {...replayProps} />, 'es');
    expect(
      screen.getByRole('dialog', { name: '¿Publicar la versión 4 de notes.title?' }),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: /^Versión 4, el borrador · / })).toBeTruthy();
    unmount();
    const { container } = renderIn(<ProfilePublishAsking {...replayProps} />, 'en-XA');
    const json = comparison.cases.map((c) => (c.input as { body: string }).body);
    const answers = [
      'Groceries for the week',
      'A picnic in the park with cake and games for everyone',
      'Groceries',
      'Picnic',
      'Train times',
    ];
    expect(
      plainEnglish(container, [
        ...data,
        ...json,
        ...answers,
        'no_quotes',
        formatDateTime('en-XA', comparison.at),
      ]),
    ).toEqual([]);
  });
});

const draft: ProfileDraft = {
  purpose: 'notes.ask',
  class: personal,
  kind: 'stream',
  published: { ...v3, version: 2, limits: { ...limits, firstTokenMs: 1500, maxSteps: 4 } },
  draft: {
    ...v3,
    version: 3,
    state: 'draft',
    candidates: [flash, haiku],
    choose: 'fastest',
    limits: { ...limits, firstTokenMs: 2000, maxSteps: 4 },
  },
  changes: ['candidates', 'choose', 'limits'],
  replay: null,
};

const draftProps = (props: Partial<ProfileDraftViewProps> = {}): ProfileDraftViewProps => ({
  draft,
  catalog: askCatalog,
  instructionVersions: ['v1', 'v2'],
  onCandidates: noop,
  onChoose: noop,
  onInstructions: noop,
  onLimits: noop,
  onCompare: noop,
  onOpenComparison: noop,
  onPublish: noop,
  onDiscard: noop,
  onBack: noop,
  ...props,
});

describe('ProfileDraftView', () => {
  it('lists the draft’s models in order, with price, cost per call and time, and moves them', () => {
    const onCandidates = vi.fn();
    renderIn(<ProfileDraftView {...draftProps({ onCandidates })} />);
    expect(screen.getByRole('heading', { name: 'Models, 2 of 3' })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'The draft’s models, in order' });
    const [first] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(within(first as HTMLElement).getByText('1. gemini-2.5-flash')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('$0.30 in, $2.50 out')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('$0.000024')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('610 ms')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Move gemini-2.5-flash up' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move gemini-2.5-flash down' }));
    expect(onCandidates).toHaveBeenLastCalledWith([haiku, flash]);
    fireEvent.click(screen.getByRole('button', { name: 'Move claude-haiku-5-5 up' }));
    expect(onCandidates).toHaveBeenLastCalledWith([haiku, flash]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove claude-haiku-5-5' }));
    expect(onCandidates).toHaveBeenLastCalledWith([flash]);
  });

  it('shows a model whose provider the class doesn’t clear disabled, with the reason', () => {
    renderIn(<ProfileDraftView {...draftProps()} />);
    const add = screen.getByRole('button', { name: 'Add gpt-5-mini' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(screen.getByText('openai isn’t cleared for the personal class.')).toBeTruthy();
  });

  it('adds a cleared model, and refuses a fourth', () => {
    const onCandidates = vi.fn();
    const { unmount } = renderIn(
      <ProfileDraftView
        {...draftProps({
          onCandidates,
          catalog,
          draft: { ...draft, class: authoring, draft: { ...draft.draft, candidates: [flash] } },
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add gpt-5-mini' }));
    expect(onCandidates).toHaveBeenLastCalledWith([flash, mini]);
    // The only model can't be removed.
    expect(
      (screen.getByRole('button', { name: 'Remove gemini-2.5-flash' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    unmount();
    renderIn(
      <ProfileDraftView
        {...draftProps({
          catalog: [
            ...catalog,
            {
              ...mini,
              model: 'gpt-5',
              inputUsdPerM: 1,
              outputUsdPerM: 8,
              p50Ms: null,
              perCallMicroUsd: null,
            },
          ],
          draft: {
            ...draft,
            class: authoring,
            draft: { ...draft.draft, candidates: [flash, haiku, mini] },
          },
        })}
      />,
    );
    expect((screen.getByRole('button', { name: 'Add gpt-5' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Add gpt-5' }).getAttribute('title')).toBe(
      'A profile has at most 3 models.',
    );
  });

  it('chooses how a model is picked, the instructions and the limits', () => {
    const onChoose = vi.fn();
    const onInstructions = vi.fn();
    const onLimits = vi.fn();
    renderIn(<ProfileDraftView {...draftProps({ onChoose, onInstructions, onLimits })} />);
    const choice = screen.getByRole('group', { name: 'Which model answers' });
    expect((within(choice).getByLabelText(/The fastest first/) as HTMLInputElement).checked).toBe(
      true,
    );
    fireEvent.click(within(choice).getByLabelText(/The cheapest first/));
    expect(onChoose).toHaveBeenCalledWith('cheapest');
    fireEvent.change(screen.getByLabelText('Instructions'), { target: { value: 'v1' } });
    expect(onInstructions).toHaveBeenCalledWith('v1');
    fireEvent.change(screen.getByLabelText('Daily cap (USD)'), { target: { value: '0.5' } });
    expect(onLimits).toHaveBeenLastCalledWith({ ...draft.draft.limits, dailyCapMicroUsd: 500_000 });
    fireEvent.change(screen.getByLabelText('Daily cap (USD)'), { target: { value: '' } });
    const { dailyCapMicroUsd: _, ...uncapped } = draft.draft.limits;
    expect(onLimits).toHaveBeenLastCalledWith(uncapped);
    fireEvent.change(screen.getByLabelText('Thinking before answering'), {
      target: { value: 'low' },
    });
    expect(onLimits).toHaveBeenLastCalledWith({ ...draft.draft.limits, reasoning: 'low' });
    fireEvent.change(screen.getByLabelText('First words within (ms)'), {
      target: { value: '1800' },
    });
    expect(onLimits).toHaveBeenLastCalledWith({ ...draft.draft.limits, firstTokenMs: 1800 });
    fireEvent.change(screen.getByLabelText('Most tokens out'), { target: { value: '300' } });
    expect(onLimits).toHaveBeenLastCalledWith({ ...draft.draft.limits, maxOutputTokens: 300 });
    expect(screen.getByLabelText('Most steps')).toBeTruthy();
  });

  it('asks for a comparison before publishing a change of models', () => {
    const onCompare = vi.fn();
    renderIn(<ProfileDraftView {...draftProps({ onCompare })} />);
    expect(
      screen.getByText(
        'Changed: the models, how one is chosen, and the limits. Compare before publishing.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Publish/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Compare with version 2' }));
    expect(onCompare).toHaveBeenCalled();
  });

  it('publishes once compared, or straight away when only the limits changed', () => {
    const onPublish = vi.fn();
    const onOpenComparison = vi.fn();
    const { unmount } = renderIn(
      <ProfileDraftView
        {...draftProps({ onPublish, onOpenComparison, draft: { ...draft, replay: comparison } })}
      />,
    );
    expect(screen.getByText(`Compared ${formatDateTime('en', comparison.at)}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the comparison' }));
    expect(onOpenComparison).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Publish version 3' }));
    expect(onPublish).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Compare again' })).toBeTruthy();
    unmount();
    const { unmount: again } = renderIn(
      <ProfileDraftView {...draftProps({ draft: { ...draft, changes: ['limits'] } })} />,
    );
    expect(screen.getByText('Changed: the limits.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish version 3' })).toBeTruthy();
    again();
    renderIn(<ProfileDraftView {...draftProps({ draft: { ...draft, changes: [] } })} />);
    expect(screen.getByText('Nothing changed yet.')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Compare with version 2',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it('shows a comparison in progress, and what is published beside the draft', () => {
    renderIn(
      <ProfileDraftView
        {...draftProps({
          draft: { ...draft, replay: { ...comparison, status: 'running', done: 1 } },
        })}
      />,
    );
    expect(screen.getByText('1 of 3 cases done.')).toBeTruthy();
    const now = screen
      .getByRole('heading', { name: 'Published now: version 2' })
      .closest('section');
    expect(within(now as HTMLElement).getByText('In your order')).toBeTruthy();
    expect(within(now as HTMLElement).getByText('Instructions v2')).toBeTruthy();
  });

  it('reads in Spanish, and has no plain English in en-XA', () => {
    const { unmount } = renderIn(<ProfileDraftView {...draftProps()} />, 'es');
    expect(screen.getByText('openai no está autorizado para la clase personal.')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Qué modelo responde' })).toBeTruthy();
    unmount();
    const { container } = renderIn(<ProfileDraftView {...draftProps()} />, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });
});
