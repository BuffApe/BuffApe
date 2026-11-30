// The Content set screens in the console: the list and its filters in the address, a new set,
// and one set's writes (add drafts, remove, submit, roll back) and its way to the Inbox, each
// read from and written to the content routes and asked before it is sent.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { drafting, drafts, EN, live, SET_ID } from '../../test/content.tsx';
import { BASE, contentApi, REVIEW_ID, tipOptions } from '../../test/content-api.tsx';
import { startConsole, urls } from '../../test/people.tsx';

const LIST = '/content/sets';
const SET = `${LIST}?set=${SET_ID}`;

const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body);
const lastQuery = (path: string) =>
  new URL(urls.filter((u) => new URL(u).pathname === path).at(-1) ?? '', 'http://x').searchParams;

describe('Content › Sets', () => {
  it('lists sets with their size; the state and kind go in the address and the request', async () => {
    const api = startConsole(contentApi().handlers, LIST, tipOptions);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sets' })).toBeTruthy();
    const list = await screen.findByRole('table', { name: 'Content sets' });
    expect(within(list).getByText('Tips · Spanish')).toBeTruthy();
    expect(within(list).getByText('2')).toBeTruthy();
    expect(api.calls.find((c) => c.key === `GET ${BASE}/sets`)?.headers['x-ape-screen']).toBe(
      'content.sets',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'In review' }));
    await waitFor(() => expect(lastQuery(`${BASE}/sets`).get('state')).toBe('in_review'));
    const shown = () => screen.getByRole('table', { name: 'Content sets' });
    await waitFor(() => expect(within(shown()).queryByText('Tips · October')).toBeNull());
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'tip' } });
    await waitFor(() => expect(lastQuery(`${BASE}/sets`).get('kind')).toBe('tip'));
    expect(window.location.search).toBe('?state=in_review&kind=tip');

    fireEvent.click(await within(shown()).findByText('Tips · Spanish'));
    await waitFor(() => expect(window.location.search).toContain('set='));
    expect(window.location.search).toContain('state=in_review');
  });

  it('starts a set: the product’s kinds, a sheet, then a dialog that says what happens', async () => {
    const api = startConsole(
      {
        ...contentApi().handlers,
        [`POST ${BASE}/sets`]: (body) => ({ body: { ...drafting, ...(body as object) } }),
      },
      LIST,
      tipOptions,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New set' }));
    const sheet = await screen.findByRole('dialog', { name: 'New set' });
    expect(
      within(within(sheet).getByLabelText('Kind'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Tip']);
    fireEvent.change(within(sheet).getByLabelText('Title'), { target: { value: 'Tips · Nov' } });
    fireEvent.change(within(sheet).getByLabelText('Language'), { target: { value: 'es' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start “Tips · Nov”' });
    expect(within(dialog).getByText('It is a translation set for Spanish.')).toBeTruthy();
    expect(sent(api, `POST ${BASE}/sets`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start set' }));
    expect(await screen.findByText('“Tips · Nov” is ready for drafts.')).toBeTruthy();
    expect(sent(api, `POST ${BASE}/sets`)).toEqual([
      { title: 'Tips · Nov', kind: 'tip', locale: 'es' },
    ]);
  });
});

describe('Content › a set', () => {
  it('adds drafts in no set of its kind, one call each, after asking', async () => {
    const { state, handlers } = contentApi();
    state.set = { ...drafting, versions: [] };
    const api = startConsole(
      {
        ...handlers,
        [`POST ${BASE}/sets/${SET_ID}/versions`]: () => {
          state.set = drafting;
          return { body: { ok: true } };
        },
      },
      SET,
      tipOptions,
    );
    expect(await screen.findByText('No drafts in this set yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add drafts' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add drafts to “Tips · October”' });
    expect(lastQuery(`${BASE}/drafts`).get('kind')).toBe('tip');
    expect(lastQuery(`${BASE}/drafts`).get('locale')).toBeNull();
    for (const d of drafts)
      fireEvent.click(within(sheet).getByRole('switch', { name: new RegExp(d.key) }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add drafts to “Tips · October”' });
    expect(within(dialog).getByText('2 drafts join the set:')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add to set' }));
    expect(await screen.findByText('2 drafts were added.')).toBeTruthy();
    expect(sent(api, `POST ${BASE}/sets/${SET_ID}/versions`)).toEqual(
      drafts.map((d) => ({ versionId: d.versionId })),
    );
    expect(await screen.findByRole('table', { name: 'Drafts in this set' })).toBeTruthy();
  });

  it('a translation set offers drafts in its language only', async () => {
    const { state, handlers } = contentApi();
    state.set = { ...drafting, locale: 'es' };
    startConsole(handlers, SET, tipOptions);
    fireEvent.click(await screen.findByRole('button', { name: 'Add drafts' }));
    const sheet = await screen.findByRole('dialog');
    expect(lastQuery(`${BASE}/drafts`).get('locale')).toBe('es');
    expect(within(sheet).getByText('Tip · search')).toBeTruthy();
    expect(within(sheet).queryByText('Tip · pin')).toBeNull();
  });

  it('removes a draft and submits for review, each after asking; then opens the review', async () => {
    const { state, handlers } = contentApi();
    const api = startConsole(
      {
        ...handlers,
        [`DELETE ${BASE}/sets/${SET_ID}/versions/${drafting.versions[0]?.id}`]: () => {
          state.set = { ...drafting, versions: drafting.versions.slice(1) };
          return { body: { ok: true } };
        },
        [`POST ${BASE}/sets/${SET_ID}/submit`]: () => {
          state.set = { ...state.set, state: 'in_review' };
          return { body: state.set };
        },
      },
      SET,
      tipOptions,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Remove daily from the set' }));
    let dialog = await screen.findByRole('dialog', { name: 'Remove “daily” from the set' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from set' }));
    expect(await screen.findByText('“daily” was removed from the set.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Tip · daily')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    dialog = await screen.findByRole('dialog', { name: 'Submit “Tips · October” for review' });
    expect(within(dialog).getByText('1 draft goes to review.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit for review' }));
    expect(
      await screen.findByText('“Tips · October” is waiting for review in the Inbox.'),
    ).toBeTruthy();
    expect(sent(api, `POST ${BASE}/sets/${SET_ID}/submit`)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Submit for review' })).toBeNull();

    // The set's review in the Inbox, found by what it is about.
    fireEvent.click(await screen.findByRole('button', { name: 'Open the review' }));
    await waitFor(() => expect(window.location.pathname).toBe('/inbox/reviews'));
    expect(window.location.search).toBe(`?item=${REVIEW_ID}`);
    expect(lastQuery('/v1/admin/inbox').get('ref')).toBe(`content_set:${SET_ID}`);
  });

  it('rolls back a live set after a dialog that says what changes', async () => {
    const { state, handlers } = contentApi();
    state.set = live;
    const api = startConsole(
      {
        ...handlers,
        [`POST ${BASE}/sets/${SET_ID}/roll-back`]: () => {
          state.set = { ...live, state: 'rolled_back' };
          return { body: state.set };
        },
      },
      SET,
      tipOptions,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog', { name: 'Roll back “Tips · October”' });
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back' }));
    expect(await screen.findByText('Rolled back', { selector: 'strong' })).toBeTruthy();
    expect(sent(api, `POST ${BASE}/sets/${SET_ID}/roll-back`)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('a draft in the set opens its item; Back keeps the list’s filters', async () => {
    startConsole(contentApi().handlers, `${SET}&state=drafting`, tipOptions);
    const list = await screen.findByRole('table', { name: 'Drafts in this set' });
    fireEvent.click(within(list).getByText('Tip · welcome'));
    await waitFor(() => expect(window.location.pathname).toBe('/content/items'));
    expect(window.location.search).toBe(`?item=${EN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tip · welcome' })).toBeTruthy();

    window.history.back();
    expect(await screen.findByRole('button', { name: 'All sets' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All sets' }));
    expect(await screen.findByRole('table', { name: 'Content sets' })).toBeTruthy();
    expect(window.location.search).toBe('?state=drafting');
  });
});
