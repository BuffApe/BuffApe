// AI › Profiles in the console, against the profile routes: the purposes (names, never operator
// IDs; a purpose with nothing published), a history (start a draft; roll back after asking), a
// draft (edits saved after a pause; comparing first; a refused comparison), the comparison (a
// missing answer while it runs and once it is done) and publishing after asking (and refused).
import type {
  ProfileDraftPage,
  ProfileHistory,
  ProfileSpec,
  ProfileVersion,
  PurposeRow,
  ReplayComparison,
} from '@buffcore/contracts/ai';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Handlers } from '../../test/helpers.tsx';
import { startConsole } from '../../test/people.tsx';
import { changesOf, specOf } from './ProfilesMap.ts';

const BASE = '/v1/admin/ai/profiles';
const P = 'notes.title';
const OWNER = '01928c6e-0000-7000-8000-000000000001';
/** An operator the list doesn't name (removed since). */
const GONE = '01928c6e-0000-7000-8000-0000000000e9';
const CALL = '01928c6e-6000-7000-8000-000000000001';
const REPLAY = '01928c6e-6000-7000-8000-0000000000aa';
const options = { features: ['ai'] };

const haiku = { provider: 'anthropic', model: 'claude-haiku-5-5' };
const flash = { provider: 'google-vertex', model: 'gemini-2.5-flash' };
const mini = { provider: 'openai', model: 'gpt-5-mini' };
const authoring = { key: 'authoring', providers: ['anthropic', 'google-vertex'], personal: false };

const spec: ProfileSpec = {
  runtime: 'direct',
  candidates: [haiku],
  choose: 'listed',
  instructions: 'v2',
  limits: { maxOutputTokens: 40, timeoutMs: 4000 },
};
const v3: ProfileVersion = {
  ...spec,
  version: 3,
  state: 'published',
  at: '2026-10-08T16:20:00.000Z',
  by: OWNER,
};
const v2: ProfileVersion = {
  ...v3,
  version: 2,
  state: 'previous',
  candidates: [flash],
  at: '2026-10-01T11:02:00.000Z',
  by: GONE,
};
const v1: ProfileVersion = { ...v2, version: 1, at: '2026-09-20T09:00:00.000Z', by: null };

const rows: PurposeRow[] = [
  { purpose: P, kind: 'call', class: 'authoring', personal: false, published: v3, hasDraft: false },
  {
    purpose: 'notes.ask',
    kind: 'agent',
    class: 'personal',
    personal: true,
    published: null,
    hasDraft: false,
  },
];

const operators = {
  body: {
    items: [{ userId: OWNER, name: 'Olivia Owner', email: 'owner@example.test' }],
    availableRoles: ['owner'],
  },
};

const answer = (status: 'ok' | 'error', output: unknown) => ({
  callId: CALL,
  status,
  output,
  error: status === 'ok' ? null : 'provider_error',
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  checks: [],
  costMicroUsd: 120,
  latencyMs: 640,
  fromLog: false,
});

const side = (version: number, candidates = [haiku]) => ({
  version,
  candidates,
  choose: 'listed' as const,
  passed: 1,
  failedChecks: 0,
  errors: 0,
  costMicroUsd: 120,
  p50Ms: 640,
  fromLog: 0,
});

const comparison = (status: 'running' | 'done'): ReplayComparison => ({
  id: REPLAY,
  purpose: P,
  at: '2026-10-12T10:00:00.000Z',
  by: OWNER,
  source: { kind: 'logged', count: 1 },
  status,
  done: status === 'done' ? 1 : 0,
  published: side(3),
  draft: side(4, [haiku, mini]),
  cases: [
    {
      id: 'c1',
      locale: 'en',
      input: { text: 'Tea notes' },
      published: answer('ok', 'Tea, in short'),
      draft: null,
    },
  ],
});

/** The profile routes over what the server remembers: the versions and the one draft. */
function profilesApi() {
  const state = {
    versions: [v3, v2, v1] as ProfileVersion[],
    draft: null as ProfileSpec | null,
    replay: null as ReplayComparison | null,
  };
  const published = () => state.versions.find((v) => v.state === 'published') ?? v3;
  const draftVersion = (): ProfileVersion | null =>
    state.draft && {
      ...state.draft,
      version: 4,
      state: 'draft',
      at: '2026-10-12T09:00:00.000Z',
      by: OWNER,
    };
  const history = (): ProfileHistory => ({
    purpose: P,
    kind: 'call',
    class: authoring,
    versions: [...[draftVersion()].filter((v) => v !== null), ...state.versions],
  });
  const page = (): ProfileDraftPage => {
    const d = draftVersion() as ProfileVersion;
    return {
      draft: {
        purpose: P,
        kind: 'call',
        class: authoring,
        published: published(),
        draft: d,
        changes: changesOf(specOf(published()), specOf(d)),
        replay: state.replay,
      },
      catalog: [haiku, flash, mini].map((m) => ({
        ...m,
        inputUsdPerM: 1,
        outputUsdPerM: 5,
        p50Ms: 700,
        perCallMicroUsd: 90,
      })),
      instructionVersions: ['v1', 'v2'],
    };
  };
  const handlers: Handlers = {
    'GET /v1/admin/operators': () => operators,
    [`GET ${BASE}`]: () => ({ body: { items: rows } }),
    [`GET ${BASE}/${P}`]: () => ({ body: history() }),
    [`GET ${BASE}/${P}/draft`]: () =>
      state.draft ? { body: page() } : { status: 404, body: { code: 'not_found' } },
    [`PUT ${BASE}/${P}/draft`]: (body) => {
      state.draft = body as ProfileSpec;
      state.replay = null;
      return { body: page() };
    },
    [`DELETE ${BASE}/${P}/draft`]: () => {
      state.draft = null;
      return { body: { ok: true } };
    },
    [`POST ${BASE}/${P}/draft/replay`]: () => {
      state.replay = comparison('running');
      return { body: state.replay };
    },
    [`GET ${BASE}/${P}/draft/replay`]: () => ({ body: state.replay }),
    [`POST ${BASE}/${P}/publish`]: () => {
      state.versions = [
        { ...(draftVersion() as ProfileVersion), state: 'published' },
        ...state.versions.map((v) => ({ ...v, state: 'previous' as const })),
      ];
      state.draft = null;
      return { body: history() };
    },
    [`POST ${BASE}/${P}/roll-back`]: () => {
      state.versions = [{ ...v2, state: 'published' }, { ...v3, state: 'previous' }, v1];
      return { body: history() };
    },
  };
  return { state, handlers };
}

const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body);

describe('AI › Profiles', () => {
  it('lists purposes with who published them by name, never an ID; one with nothing published says so', async () => {
    startConsole(profilesApi().handlers, '/ai/profiles', options);
    const list = await screen.findByRole('table', { name: 'AI purposes' });
    expect(await within(list).findByText(/by Olivia Owner/)).toBeTruthy();
    expect(within(list).getByText('None published: its calls fail')).toBeTruthy();
    expect(document.body.textContent).not.toContain(OWNER);
    fireEvent.click(within(list).getByText(P));
    expect(await screen.findByRole('table', { name: 'Profile versions' })).toBeTruthy();
    expect(window.location.search).toBe(`?purpose=${P}`);
  });

  it('shows the history with names (someone on the team for an unknown ID, the code for null)', async () => {
    startConsole(profilesApi().handlers, `/ai/profiles?purpose=${P}`, options);
    const versions = await screen.findByRole('table', { name: 'Profile versions' });
    expect(await within(versions).findByText(/by Olivia Owner/)).toBeTruthy();
    expect(within(versions).getByText(/by someone on the team/)).toBeTruthy();
    expect(within(versions).getByText(/by the product’s code/)).toBeTruthy();
    expect(document.body.textContent).not.toContain(GONE);
  });

  it('rolls back only after asking, then says which version new calls use', async () => {
    const api = startConsole(profilesApi().handlers, `/ai/profiles?purpose=${P}`, options);
    fireEvent.click(await screen.findByRole('button', { name: 'Roll back to version 2' }));
    const dialog = await screen.findByRole('dialog', { name: `Roll ${P} back to version 2?` });
    expect(within(dialog).getByText('Work already running finishes on version 3.')).toBeTruthy();
    expect(sent(api, `POST ${BASE}/${P}/roll-back`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back to version 2' }));
    expect(await screen.findByText(`${P} uses version 2 again.`)).toBeTruthy();
    expect(sent(api, `POST ${BASE}/${P}/roll-back`)).toEqual([{ version: 2 }]);
  });

  it('starts a draft from the published version, saves an edit after a pause, and compares first', async () => {
    const { state, handlers } = profilesApi();
    const api = startConsole(handlers, `/ai/profiles?purpose=${P}`, options);
    fireEvent.click(await screen.findByRole('button', { name: 'Start a draft' }));
    await screen.findByText('Nothing changed yet.');
    expect(sent(api, `PUT ${BASE}/${P}/draft`)).toEqual([spec]);
    expect(window.location.search).toBe(`?purpose=${P}&step=draft`);

    fireEvent.click(screen.getByRole('button', { name: 'Add gpt-5-mini' }));
    // Shown at once; saved after the pause.
    expect(await screen.findByText('Changed: the models. Compare before publishing.')).toBeTruthy();
    await waitFor(() => expect(state.draft?.candidates).toEqual([haiku, mini]), { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Publish version 4' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Compare with version 3' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Replay comparison' }),
    ).toBeTruthy();
    expect(sent(api, `POST ${BASE}/${P}/draft/replay`)).toHaveLength(1);
    expect(window.location.search).toBe(`?purpose=${P}&step=replay`);
    // Running: the draft's answer is on its way; the comparison names who ran it.
    expect(screen.getByText('Waiting to run')).toBeTruthy();
    expect(screen.getByText(/by Olivia Owner/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Publish version 4' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('saves what is waiting before comparing, and says why a comparison is refused', async () => {
    const { state, handlers } = profilesApi();
    state.draft = spec;
    const api = startConsole(
      {
        ...handlers,
        [`POST ${BASE}/${P}/draft/replay`]: () => ({
          status: 409,
          body: {
            code: 'replay_no_cases',
            messageKey: 'ai.errors.replayNoCases',
            message: 'There is nothing to compare with.',
          },
        }),
      },
      `/ai/profiles?purpose=${P}&step=draft`,
      options,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add gpt-5-mini' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compare with version 3' }));
    expect(await screen.findByText('There is nothing to compare with.')).toBeTruthy();
    // The edit was saved first, at once.
    expect(sent(api, `PUT ${BASE}/${P}/draft`)).toEqual([{ ...spec, candidates: [haiku, mini] }]);
    expect(window.location.search).toBe(`?purpose=${P}&step=draft`);
  });

  it('a finished comparison says "No answer" for a side that never answered; publishing asks first', async () => {
    const { state, handlers } = profilesApi();
    state.draft = { ...spec, candidates: [haiku, mini] };
    state.replay = comparison('done');
    const api = startConsole(handlers, `/ai/profiles?purpose=${P}&step=replay`, options);
    expect(await screen.findByText('No answer')).toBeTruthy();
    expect(screen.queryByText('Waiting to run')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Publish version 4' }));
    const dialog = await screen.findByRole('dialog', { name: `Publish version 4 of ${P}?` });
    expect(
      within(dialog).getByText(`New ${P} calls use version 4: claude-haiku-5-5 and gpt-5-mini.`),
    ).toBeTruthy();
    expect(sent(api, `POST ${BASE}/${P}/publish`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish version 4' }));
    expect(await screen.findByText(`${P} uses version 4 now.`)).toBeTruthy();
    expect(sent(api, `POST ${BASE}/${P}/publish`)).toHaveLength(1);
    expect(window.location.search).toBe(`?purpose=${P}`);
    expect(await screen.findByRole('table', { name: 'Profile versions' })).toBeTruthy();
  });

  it('a refused publish stays in the dialog with the reason; a changed runtime is named', async () => {
    const { state, handlers } = profilesApi();
    state.draft = { ...spec, runtime: 'claude-agent' };
    state.replay = { ...comparison('done'), draft: side(4) };
    startConsole(
      {
        ...handlers,
        [`POST ${BASE}/${P}/publish`]: () => ({
          status: 409,
          body: {
            code: 'profile_refused',
            messageKey: 'ai.errors.profileRefused',
            message: 'This profile can’t run here for this purpose.',
            details: { problems: ['the claude-agent runtime has no key'] },
          },
        }),
      },
      `/ai/profiles?purpose=${P}&step=draft`,
      options,
    );
    expect(await screen.findByText('Changed: the runtime.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish version 4' }));
    const dialog = await screen.findByRole('dialog', { name: `Publish version 4 of ${P}?` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish version 4' }));
    expect(
      await within(dialog).findByText('This profile can’t run here for this purpose.'),
    ).toBeTruthy();
    expect(window.location.search).toBe(`?purpose=${P}&step=draft`);
  });

  it('discards the draft and goes back to the history', async () => {
    const { state, handlers } = profilesApi();
    state.draft = spec;
    startConsole(handlers, `/ai/profiles?purpose=${P}&step=draft`, options);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard the draft' }));
    expect(await screen.findByRole('button', { name: 'Start a draft' })).toBeTruthy();
    expect(state.draft).toBeNull();
  });

  it('a limit out of range is never saved, and publishing says to check the limits', async () => {
    const { state, handlers } = profilesApi();
    state.draft = { ...spec, limits: { ...spec.limits, maxOutputTokens: 80 } };
    const api = startConsole(handlers, `/ai/profiles?purpose=${P}&step=draft`, options);
    const field = await screen.findByLabelText('Time limit (ms)');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish version 4' }));
    const dialog = await screen.findByRole('dialog', { name: `Publish version 4 of ${P}?` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish version 4' }));
    expect(
      await within(dialog).findByText('Check the limits: a number is missing or out of range.'),
    ).toBeTruthy();
    expect(sent(api, `PUT ${BASE}/${P}/draft`)).toEqual([]);
    expect(sent(api, `POST ${BASE}/${P}/publish`)).toEqual([]);
  });
});
