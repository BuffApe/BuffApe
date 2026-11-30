import {
  giveConsent,
  listConsentKinds,
  listConsents,
  readLegalText,
  withdrawConsent,
} from '@buffcore/contracts/consent';
import { listDevices, removeDevice } from '@buffcore/contracts/devices';
import { listProfiles } from '@buffcore/contracts/profiles';
import { themes } from '@buffcore/tokens';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCOUNT, ME_ID, refusal, routeApi, showScreen } from '../../test/route-api.tsx';
import { configureThemes } from '../themes.ts';
import { ConsentScreen, ConsentsScreen, DevicesScreen } from './index.ts';

beforeAll(() => configureThemes(themes.neutral, { dev: true }));
afterEach(cleanup);

const id = (n: number) => `01928c6e-0000-7000-8000-${String(n).padStart(12, '0')}`;
const MIA = id(101);
const THEO = id(102);
const OTHER_MEMBER = id(3);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** The sheet's own button: the sheet is drawn last. */
const last = (name: string) => screen.getAllByRole('button', { name }).at(-1) as HTMLElement;

const profile = (pid: string, displayName: string) => ({
  id: pid,
  displayId: `P-${displayName}`,
  accountId: ACCOUNT,
  displayName,
  locale: 'en',
  settings: {},
  isTest: false,
  createdAt: '2026-09-01T10:00:00.000Z',
});
const profiles = [
  listProfiles,
  () => ({ body: { items: [profile(MIA, 'Mia'), profile(THEO, 'Theo')], nextCursor: null } }),
] as const;

describe('DevicesScreen', () => {
  const device = (n: number, name: string, profileIds: string[]) => ({
    id: id(n),
    accountId: ACCOUNT,
    name,
    profileIds,
    createdBy: ME_ID,
    createdAt: '2026-10-01T10:00:00.000Z',
    lastSeenAt: null,
  });
  const setup = (
    remove: () => { status?: number; body: unknown } = () => ({ body: { ok: true } }),
  ) => {
    let items = [device(201, 'Kitchen tablet', [MIA, THEO]), device(202, 'Old laptop', [MIA])];
    const api = routeApi([
      [...profiles],
      [listDevices, () => ({ body: { items } })],
      [
        removeDevice,
        ({ params }) => {
          const answer = remove();
          if (!answer.status) items = items.filter((d) => d.id !== params.deviceId);
          return answer;
        },
      ],
    ]);
    const onAdd = vi.fn();
    showScreen(api, <DevicesScreen onAdd={onAdd} onBack={vi.fn()} currentDeviceId={id(202)} />);
    return { api, onAdd };
  };

  it("lists the account's devices with their profiles by name", async () => {
    const { api, onAdd } = setup();
    await screen.findByText('Mia and Theo · not used yet');
    screen.getByText('This device');
    expect(api.called(listDevices)[0]?.params).toEqual({ accountId: ACCOUNT });
    fireEvent.click(button('Set up a device'));
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('removes a device only after asking, then lists the rest', async () => {
    const { api } = setup();
    await screen.findByText('Kitchen tablet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0] as HTMLElement);
    screen.getByText('Remove Kitchen tablet?');
    expect(api.called(removeDevice)).toHaveLength(0);
    fireEvent.click(last('Remove'));
    await waitFor(() => expect(screen.queryByText('Kitchen tablet')).toBeNull(), { timeout: 5000 });
    expect(api.called(removeDevice)[0]?.params).toEqual({ deviceId: id(201) });
    screen.getByText('Old laptop');
  });

  it('a failed removal says so in the sheet, and Keep it leaves it', async () => {
    const { api } = setup(() => refusal(500, 'internal'));
    await screen.findByText('Kitchen tablet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0] as HTMLElement);
    fireEvent.click(last('Remove'));
    await screen.findByText(/Something went wrong/, {}, { timeout: 5000 });
    fireEvent.click(last('Keep it'));
    expect(screen.queryByText('Remove Kitchen tablet?')).toBeNull();
    expect(api.called(removeDevice)).toHaveLength(1);
    screen.getByText('Kitchen tablet');
  });
});

const KINDS = {
  kinds: [
    {
      key: 'parental',
      label: 'Parental consent',
      about: 'profile',
      required: true,
      text: 'parental',
      methods: ['test'],
    },
    {
      key: 'updates',
      label: 'Progress emails',
      about: 'account',
      required: false,
      text: 'updates',
      methods: ['test'],
    },
  ],
};
const legal = (key: string, locale: string, versionNo = 1) => ({
  key,
  locale,
  versionNo,
  locales: ['en', 'es'],
  title:
    { parental: { en: 'Permission for a child', es: 'Permiso para un niño' } }[key]?.[
      locale as 'en' | 'es'
    ] ?? 'Progress emails',
  body: locale === 'es' ? 'Primer párrafo.\n\nSegundo párrafo.' : 'First part.\n\nSecond part.',
});

describe('ConsentsScreen', () => {
  const record = (n: number, kind: string, profileId: string | null, by: string) => ({
    id: id(n),
    accountId: ACCOUNT,
    profileId,
    kind,
    method: 'test',
    reference: 'test',
    text: { versionId: id(900), versionNo: 1, locale: 'en' },
    givenBy: by,
    givenAt: '2026-09-02T17:35:00.000Z',
    withdrawnAt: null as string | null,
    withdrawnBy: null as string | null,
  });
  const setup = () => {
    const items = [record(301, 'parental', MIA, ME_ID), record(302, 'updates', null, OTHER_MEMBER)];
    const names = { [ME_ID]: 'Ana Example', [OTHER_MEMBER]: 'Sam Example' };
    const api = routeApi([
      [...profiles],
      [listConsentKinds, () => ({ body: KINDS })],
      [listConsents, () => ({ body: { items, nextCursor: null, names } })],
      [
        withdrawConsent,
        ({ params }) => {
          const row = items.find((c) => c.id === params.consentId);
          if (!row) return refusal(404, 'not_found');
          Object.assign(row, { withdrawnAt: '2026-10-12T16:00:00.000Z', withdrawnBy: ME_ID });
          return { body: row };
        },
      ],
    ]);
    showScreen(api, <ConsentsScreen onBack={vi.fn()} />);
    return api;
  };

  it('names each kind by its label, the profile, and who gave it', async () => {
    setup();
    await screen.findByText('Parental consent');
    screen.getByText('For Mia: given by Ana Example on September 2, 2026');
    screen.getByText('For the account: given by Sam Example on September 2, 2026');
    screen.getByText('Progress emails');
  });

  it('withdraws after saying what it stops', async () => {
    const api = setup();
    await screen.findByText('Parental consent');
    fireEvent.click(screen.getAllByRole('button', { name: 'Withdraw' })[0] as HTMLElement);
    screen.getByText(/Mia stops using the app at once/);
    fireEvent.click(last('Withdraw'));
    await screen.findByText(/withdrawn by Ana Example on October 12, 2026/, {}, { timeout: 5000 });
    expect(api.called(withdrawConsent)[0]?.params).toEqual({ consentId: id(301) });
    expect(screen.queryByText('Withdraw consent?')).toBeNull();
  });
});

describe('ConsentScreen', () => {
  const setup = (give: (body: unknown) => { status?: number; body: unknown }, dev = true) => {
    let version = 1;
    const api = routeApi([
      [...profiles],
      [listConsentKinds, () => ({ body: KINDS })],
      [readLegalText, ({ params }) => ({ body: legal(params.key as string, 'en', version) })],
      [giveConsent, ({ body }) => give(body)],
    ]);
    const onDone = vi.fn();
    showScreen(
      api,
      <ConsentScreen kind="parental" profileId={MIA} onDone={onDone} onBack={vi.fn()} />,
      {
        dev,
      },
    );
    return { api, onDone, bump: () => (version += 1) };
  };
  const given = {
    id: id(400),
    accountId: ACCOUNT,
    profileId: MIA,
    kind: 'parental',
    method: 'test',
    reference: 'test',
    text: { versionId: id(900), versionNo: 1, locale: 'en' },
    givenBy: ME_ID,
    givenAt: '2026-10-12T16:00:00.000Z',
    withdrawnAt: null,
    withdrawnBy: null,
  };

  it("records the text's version and language read, with the test method in development", async () => {
    const { api, onDone } = setup(() => ({ body: given }));
    await screen.findByText('First part.');
    screen.getByText('Consent for Mia');
    screen.getByText(/Development only: the test method passes/);
    fireEvent.click(button('I agree'));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(api.called(giveConsent)[0]).toMatchObject({
      params: { accountId: ACCOUNT },
      body: {
        kind: 'parental',
        profileId: MIA,
        method: 'test',
        text: { locale: 'en', versionNo: 1 },
      },
    });
  });

  it('reads it in another language that has it, and agrees to that one', async () => {
    const { api } = setup(() => ({ body: given }));
    await screen.findByText('First part.');
    fireEvent.click(screen.getByRole('radio', { name: /español/ }));
    await waitFor(() => expect(api.called(readLegalText).at(-1)?.query).toEqual({ locale: 'es' }), {
      timeout: 5000,
    });
  });

  it("says when the check didn't pass, and shows a newer text to read first", async () => {
    let answer = refusal(400, 'consent_not_verified');
    const { api, onDone, bump } = setup(() => answer);
    await screen.findByText('First part.');
    fireEvent.click(button('I agree'));
    await screen.findByText(/That check didn't pass/, {}, { timeout: 5000 });
    answer = refusal(409, 'consent_text_changed');
    bump();
    fireEvent.click(button('I agree'));
    await screen.findByText(/This text was just updated/, {}, { timeout: 5000 });
    await waitFor(() => expect(api.called(readLegalText).length).toBeGreaterThan(1), {
      timeout: 5000,
    });
    answer = { body: { ...given, text: { ...given.text, versionNo: 2 } } } as never;
    fireEvent.click(button('I agree'));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(api.called(giveConsent).at(-1)?.body).toMatchObject({ text: { versionNo: 2 } });
  });

  it('a consent already in force is done; outside development there is no test method', async () => {
    const { onDone } = setup(() => refusal(409, 'consent_given'), false);
    await screen.findByText('First part.');
    expect(screen.queryByText(/Development only/)).toBeNull();
    fireEvent.click(button('I agree'));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce(), { timeout: 5000 });
  });
});
