// The Content item screens in the console: the rail, the list and its filters in the address, an
// item with its sets, languages and history, compare, edit (JSON or the product's editor) and add
// a language, each read from and written to the content routes.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EN, ES, rows, V1, V2, V3 } from '../../test/content.tsx';
import { BASE, contentApi, contents, savedVersion, tipOptions } from '../../test/content-api.tsx';
import type { Handlers } from '../../test/helpers.tsx';
import { query, startConsole, urls } from '../../test/people.tsx';

const LIST = '/content/items';
const ITEM = `${LIST}?item=${EN}`;
const notFound = { status: 404, body: { code: 'not_found', messageKey: 'core.errors.notFound' } };

/** The calls made with this method and path, in order. */
const sent = (api: { calls: { key: string; body: unknown }[] }, key: string) =>
  api.calls.filter((c) => c.key === key).map((c) => c.body);
/** The query of the last request to this path. */
const lastQuery = (path: string) =>
  new URL(urls.filter((u) => new URL(u).pathname === path).at(-1) ?? '', 'http://x').searchParams;

describe('Content › Items', () => {
  it('is in the rail after the Inbox, and lists every item; outdated translations are marked', async () => {
    const api = startConsole(contentApi().handlers, LIST, tipOptions);
    expect(await screen.findByRole('heading', { level: 1, name: 'Items' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Console' }).textContent as string;
    expect(rail.indexOf('Content')).toBeGreaterThan(rail.indexOf('Inbox'));
    expect(rail).toContain('Items');
    expect(rail).toContain('Sets');
    const list = await screen.findByRole('table', { name: 'Content items' });
    expect(within(list).getByText('Outdated')).toBeTruthy();
    expect(within(list).getAllByText('Tip')).toHaveLength(2);
    // Not a sensitive read: no audit line; the screen key still goes with the call.
    expect(screen.queryByRole('note')).toBeNull();
    expect(api.calls.find((c) => c.key === `GET ${BASE}/items`)?.headers['x-ape-screen']).toBe(
      'content.items',
    );
  });

  it('keeps the filters in the address and sends them; an item opens and Back keeps them', async () => {
    startConsole(contentApi().handlers, LIST, tipOptions);
    await screen.findByRole('table', { name: 'Content items' });
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'tip' } });
    await waitFor(() => expect(query('kind')).toBe('tip'));
    // The page's Language filter, not the console's language switch.
    const page = screen.getByRole('main');
    fireEvent.change(within(page).getByLabelText('Language'), { target: { value: 'es' } });
    await waitFor(() => expect(lastQuery(`${BASE}/items`).get('locale')).toBe('es'));
    expect(window.location.search).toBe('?kind=tip&locale=es');
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: 'wel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(lastQuery(`${BASE}/items`).get('q')).toBe('wel'));

    const list = screen.getByRole('table', { name: 'Content items' });
    fireEvent.click(within(list).getAllByText('English')[0] as HTMLElement);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tip · welcome' })).toBeTruthy();
    expect(window.location.search).toContain(`item=${EN}`);
    fireEvent.click(screen.getByRole('button', { name: 'All items' }));
    await screen.findByRole('table', { name: 'Content items' });
    expect(window.location.search).toBe('?kind=tip&locale=es&q=wel');
  });

  it('shows an error, and tries again', async () => {
    let up = false;
    const { handlers } = contentApi();
    const list = handlers[`GET ${BASE}/items`] as NonNullable<Handlers[string]>;
    startConsole(
      { ...handlers, [`GET ${BASE}/items`]: (b, h) => (up ? list(b, h) : notFound) },
      LIST,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    up = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Content items' })).toBeTruthy();
  });
});

describe('Content › an item', () => {
  it('shows its draft, the sets its versions are in, its languages and its history', async () => {
    startConsole(contentApi().handlers, ITEM, tipOptions);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tip · welcome' })).toBeTruthy();
    const json = await screen.findByRole('region', { name: 'Content of welcome, version 3' });
    expect(json.textContent).toContain('Welcome back! Write a note.');
    expect(await screen.findByText('Version 3, in “Tips · October”')).toBeTruthy();
    // One read for the sets of this item, one for the item in every language.
    expect(lastQuery(`${BASE}/sets`).get('itemId')).toBe(EN);
    expect(lastQuery(`${BASE}/items`).get('key')).toBe('welcome');
    expect(lastQuery(`${BASE}/items`).get('kind')).toBe('tip');
    const languages = await screen.findByRole('table', { name: 'Languages' });
    const history = screen.getByRole('table', { name: 'Versions of this item, newest first' });
    expect(await within(history).findByText('Tips · September')).toBeTruthy();
    expect(within(history).getAllByText('Olivia Owner').length).toBeGreaterThan(0);

    // Another language opens that item.
    fireEvent.click(within(languages).getByText('Spanish'));
    expect(
      await screen.findByRole('region', { name: 'Content of welcome, version 1' }),
    ).toBeTruthy();
    expect(window.location.search).toContain(`item=${ES}`);
    expect(screen.getByText('Outdated', { selector: 'strong' })).toBeTruthy();
  });

  it('says so when the item is not there, and tries again', async () => {
    let found = false;
    const { handlers } = contentApi();
    const read = handlers[`GET ${BASE}/items/${EN}`] as NonNullable<Handlers[string]>;
    startConsole(
      { ...handlers, [`GET ${BASE}/items/${EN}`]: (b, h) => (found ? read(b, h) : notFound) },
      ITEM,
      tipOptions,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    expect(screen.getByRole('button', { name: 'All items' })).toBeTruthy();
    found = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Tip · welcome' })).toBeTruthy();
  });

  it('compares the draft with what is live, picks others, and a history row opens beside it', async () => {
    startConsole(contentApi().handlers, ITEM, tipOptions);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare versions' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Compare versions' })).toBeTruthy();
    expect(window.location.search).toContain('view=compare');
    expect((screen.getByLabelText('Version') as HTMLSelectElement).value).toBe(V2);
    expect((screen.getByLabelText('Compared with') as HTMLSelectElement).value).toBe(V3);
    expect(
      (await screen.findByRole('region', { name: 'Content of welcome, version 2' })).textContent,
    ).toContain(contents[V2]?.text);

    fireEvent.change(screen.getByLabelText('Version'), { target: { value: V1 } });
    expect(
      await screen.findByRole('region', { name: 'Content of welcome, version 1' }),
    ).toBeTruthy();
    expect(window.location.search).toContain(`start=${V1}`);
    expect(window.location.search).toContain(`end=${V3}`);

    fireEvent.click(screen.getByRole('button', { name: 'Back to the item' }));
    const history = await screen.findByRole('table', {
      name: 'Versions of this item, newest first',
    });
    expect(window.location.search).toBe(`?item=${EN}`);
    fireEvent.click(within(history).getByText('Version 1'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Compare versions' })).toBeTruthy();
    expect((screen.getByLabelText('Version') as HTMLSelectElement).value).toBe(V1);
    expect((screen.getByLabelText('Compared with') as HTMLSelectElement).value).toBe(V3);
  });

  it('edits the draft as JSON: asks, saves, and the item says it is saved', async () => {
    const { state, handlers } = contentApi();
    const api = startConsole(
      {
        ...handlers,
        [`PUT ${BASE}/items/${EN}/draft`]: (body) => {
          const { content } = body as { content: Record<string, unknown> };
          state.contents[V3] = content;
          return { body: savedVersion(content) };
        },
      },
      ITEM,
      tipOptions,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    const field = (await screen.findByLabelText('Content (JSON)')) as HTMLTextAreaElement;
    expect(JSON.parse(field.value)).toEqual(contents[V3]);
    expect(screen.getByText('Changes the draft, version 3.')).toBeTruthy();
    expect(window.location.search).toContain('view=edit');

    fireEvent.change(field, { target: { value: '{ "text": "Welcome back." }' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Save the draft of Tip “welcome” (English)',
    });
    expect(
      within(dialog).getByText(
        'Tip “welcome” (English): draft version 3 changes to what you wrote.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    // Nothing is sent until the dialog is confirmed.
    expect(sent(api, `PUT ${BASE}/items/${EN}/draft`)).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('The draft is saved.')).toBeTruthy();
    expect(sent(api, `PUT ${BASE}/items/${EN}/draft`)).toEqual([
      { content: { text: 'Welcome back.' } },
    ]);
    expect(window.location.search).toBe(`?item=${EN}`);
    expect(
      (await screen.findByRole('region', { name: 'Content of welcome, version 3' })).textContent,
    ).toContain('Welcome back.');
  });

  it('a refused save shows the server’s reasons on the page; text that isn’t JSON is never sent', async () => {
    const api = startConsole(
      {
        ...contentApi().handlers,
        [`PUT ${BASE}/items/${EN}/draft`]: () => ({
          status: 400,
          body: {
            code: 'validation_failed',
            messageKey: 'core.errors.validationFailed',
            details: { issues: [{ path: 'body/content/text', message: 'Too short' }] },
          },
        }),
      },
      `${ITEM}&view=edit`,
      tipOptions,
    );
    const field = await screen.findByLabelText('Content (JSON)');
    fireEvent.change(field, { target: { value: '{ "text": ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('The draft wasn’t saved')).toBeTruthy();
    expect(screen.getByText(/This isn’t JSON yet/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.change(field, { target: { value: '{ "text": "" }' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Some details need fixing.')).toBeTruthy();
    expect(screen.getByText('text')).toBeTruthy();
    expect(screen.getByText(/Too short/)).toBeTruthy();
    expect(screen.queryByText('The draft is saved.')).toBeNull();
    expect(sent(api, `PUT ${BASE}/items/${EN}/draft`)).toHaveLength(1);
    expect(window.location.search).toContain('view=edit');
  });

  it('opens the product’s own editor for its kind, which saves through the same dialog', async () => {
    const Edit = ({
      content,
      onSave,
      onCancel,
    }: {
      content: unknown;
      onSave: (content: Record<string, unknown>) => void;
      onCancel: () => void;
    }) => (
      <div>
        <p>Lesson Studio: {(content as { text: string }).text}</p>
        <button type="button" onClick={() => onSave({ text: 'From the studio' })}>
          Studio save
        </button>
        <button type="button" onClick={onCancel}>
          Studio cancel
        </button>
      </div>
    );
    const api = startConsole(
      {
        ...contentApi().handlers,
        [`PUT ${BASE}/items/${EN}/draft`]: (body) => ({
          body: savedVersion((body as { content: unknown }).content),
        }),
      },
      `${ITEM}&view=edit`,
      { ...tipOptions, contentKinds: { tip: { label: 'tips.kind', Edit } } },
    );
    expect(await screen.findByText(`Lesson Studio: ${contents[V3]?.text}`)).toBeTruthy();
    expect(screen.queryByLabelText('Content (JSON)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Studio save' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('The draft is saved.')).toBeTruthy();
    expect(sent(api, `PUT ${BASE}/items/${EN}/draft`)).toEqual([
      { content: { text: 'From the studio' } },
    ]);
  });

  it('adds a language: sheet, then a dialog that says what happens', async () => {
    const { handlers } = contentApi();
    let variants = rows.filter((r) => r.id === EN);
    const api = startConsole(
      {
        ...handlers,
        [`GET ${BASE}/items`]: () => ({ body: { items: variants, nextCursor: null } }),
        [`POST ${BASE}/items/${EN}/variants`]: () => {
          variants = rows;
          return { body: { id: ES } };
        },
      },
      ITEM,
      tipOptions,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add a language' }));
    const sheet = await screen.findByRole('dialog', { name: 'Add a language' });
    expect(
      within(sheet)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Spanish']);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Add Spanish to Tip “welcome” (English)',
    });
    expect(within(dialog).getByText(/People reading in Spanish keep getting English/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add language' }));
    expect(
      await screen.findByText('Spanish was added. Its draft is ready to translate.'),
    ).toBeTruthy();
    expect(sent(api, `POST ${BASE}/items/${EN}/variants`)).toEqual([{ locale: 'es' }]);
    // The new language is listed, and none is left to add.
    expect(await screen.findByRole('table', { name: 'Languages' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a language' })).toBeNull();
  });
});
