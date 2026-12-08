// The Inbox screens in the console: routes, filters in the address, assignment, and the whole of
// set review: compare, remove, send back, publish, roll back.
import { route } from '@buffcore/contracts';
import type { InboxItem } from '@buffcore/contracts/inbox';
import { CONSOLE_LANGUAGES, formatDateTime } from '@buffcore/i18n';
import { useAction } from '@buffcore/sdk/react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type InboxPanelProps, useAdmin } from '../../admin-context.ts';
import type { Handlers } from '../../test/helpers.tsx';
import { plainEnglish } from '../../test/helpers.tsx';
import {
  alertItem,
  DRAFT,
  FIRST,
  itemRoute,
  ME,
  operators,
  publishedSet,
  resolvedItem,
  reviewItem,
  row,
  SET_ID,
  set,
  setRoute,
  versionHandlers,
} from '../../test/inbox.tsx';
import { page, query, startConsole } from '../../test/people.tsx';

const notFound = { status: 404, body: { code: 'not_found', messageKey: 'core.errors.notFound' } };
/**
 * A refusal from a module: the console has no catalog for its key (`inbox.errors.*`,
 * `content.errors.*`), so it shows `message`, the sentence the server sends in the operator's language.
 */
const refuse = (code: string, messageKey: string, message: string, status = 409) => ({
  status,
  body: { code, messageKey, message },
});
const LIST = '/inbox/reviews';
const REVIEW = `${LIST}?item=${reviewItem.id}`;
const Tip = ({ content }: { content: unknown }) => (
  <p>Tip card: {(content as { text: string }).text}</p>
);
const tips = { tip: { label: 'tips.kind', Render: Tip } };
const product = { catalogs: [{ en: { 'tips.kind': 'Tip' }, es: { 'tips.kind': 'Consejo' } }] };
/** A product's kind whose versions reach no one: it says so in the approve dialog. */
const designOptions = {
  contentKinds: { design: { label: 'designs.kind', publishNote: 'designs.publishNote' } },
  catalogs: [
    {
      en: {
        'designs.kind': 'Design',
        'designs.publishNote':
          'This version becomes the approved design for these screens. Nobody using the app sees a change.',
      },
      es: {
        'designs.kind': 'Diseño',
        'designs.publishNote':
          'Esta versión pasa a ser el diseño aprobado de estas pantallas. Quienes usan la app no ven ningún cambio.',
      },
    },
  ],
};

/** The route the embedded preview asks for its token. */
const mintsTokens: Handlers = {
  'POST /v1/admin/preview-tokens': () => ({
    body: { token: 'tok-1', expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() },
  }),
};

/** What the server remembers about one review, for the writes to change. */
function review(start = { set, item: reviewItem }) {
  const state = { ...start };
  const handlers: Handlers = {
    ...operators,
    ...versionHandlers(),
    'GET /v1/admin/inbox': () => page([row(state.item)]),
    [itemRoute(reviewItem)]: () => ({ body: state.item }),
    [setRoute]: () => ({ body: state.set }),
  };
  return { state, handlers };
}

const resolved = (resolution: string) => ({
  ...reviewItem,
  status: 'resolved' as const,
  resolution,
  resolvedAt: '2026-10-07T09:00:00.000Z',
  resolvedBy: ME,
});

/** An item of a kind the product's own module opens, with a panel for it (`inboxKinds`). */
const noteReview: InboxItem = {
  ...alertItem,
  id: '01928c6e-0000-7000-8000-000000000031',
  displayId: 'IN-NRV01',
  kind: 'note_review',
  subject: 'A note to check',
  priority: 'normal',
  assigneeId: null,
  ref: 'note:n1',
  detail: { noteId: 'n1' },
};
/** The product's own route, which closes the item with `resolveByRef`. */
const keepNote = route({
  method: 'POST',
  path: '/v1/admin/notes/keep',
  body: z.object({ noteId: z.string() }),
  response: z.object({ ok: z.boolean() }),
  name: 'keep_note',
});
/** The product's panel: what it was given, and an action through its own route. */
const notePanel = (seen: InboxPanelProps[]) =>
  function NotePanel(props: InboxPanelProps) {
    seen.push(props);
    const keep = useAction(useAdmin().api, keepNote);
    return (
      <section aria-label="The note">
        {props.item.status === 'open' && (
          <button type="button" onClick={() => keep.mutate({ body: { noteId: 'n1' } })}>
            Keep the note
          </button>
        )}
      </section>
    );
  };

/** The bodies sent with writes, in order. */
const writes = (api: { calls: { key: string; body: unknown }[] }, prefix: string) =>
  api.calls.filter((c) => c.key.startsWith(prefix));

describe('Inbox list', () => {
  it('is in the rail after People, and opens on the open items, newest first', async () => {
    const api = startConsole(
      {
        ...operators,
        'GET /v1/admin/inbox': () => page([row(reviewItem), row(alertItem)]),
      },
      LIST,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(await screen.findByText('Flow tips')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Reviews' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Console' }).textContent as string;
    expect(rail.indexOf('People')).toBeGreaterThan(-1);
    expect(rail.indexOf('Inbox')).toBeGreaterThan(rail.indexOf('People'));
    expect(rail).toContain('Reviews');
    expect(query('status')).toBe('open');
    expect(query('kind')).toBeNull();
    // Not a sensitive read, so no audit line; the screen key still goes with the call.
    expect(screen.queryByRole('note')).toBeNull();
    expect(api.calls.find((c) => c.key === 'GET /v1/admin/inbox')?.headers['x-ape-screen']).toBe(
      'inbox.reviews',
    );
    // Who has what: the operators' names, or "You".
    expect(screen.getByText('Max Member')).toBeTruthy();
    expect(screen.getByText('Unassigned')).toBeTruthy();
  });

  it('filters by status and kind, and keeps both in the address', async () => {
    startConsole(
      {
        ...operators,
        'GET /v1/admin/inbox': () =>
          page(
            query('status') === 'resolved'
              ? [row(resolvedItem)]
              : query('kind') === 'set_review'
                ? [row(reviewItem)]
                : [row(reviewItem), row(alertItem)],
          ),
      },
      LIST,
    );
    expect(await screen.findByText('Mail queue is slow')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'set_review' } });
    await waitFor(() => expect(screen.queryByText('Mail queue is slow')).toBeNull());
    expect(query('kind')).toBe('set_review');
    expect(window.location.search).toBe('?kind=set_review');

    fireEvent.click(screen.getByRole('tab', { name: 'Resolved' }));
    expect(await screen.findByText('Older tips')).toBeTruthy();
    expect(query('status')).toBe('resolved');
    expect(query('kind')).toBe('set_review');
    expect(window.location.search).toContain('status=resolved');
    expect(screen.getByRole('tab', { name: 'Resolved' }).getAttribute('aria-selected')).toBe(
      'true',
    );

    // Back to the plain inbox: a plain address.
    fireEvent.click(screen.getByRole('tab', { name: 'Open' }));
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: '' } });
    expect(await screen.findByText('Mail queue is slow')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('lists the kinds it has seen, so a product’s items can be filtered too', async () => {
    startConsole({ ...operators, 'GET /v1/admin/inbox': () => page([row(alertItem)]) }, LIST);
    await screen.findByText('Mail queue is slow');
    const kinds = within(screen.getByLabelText('Kind'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(kinds).toEqual(['All kinds', 'Set review', 'alert']);
  });

  it('says nothing is waiting when the inbox is empty', async () => {
    startConsole({ ...operators, 'GET /v1/admin/inbox': () => page([]) }, LIST);
    expect(await screen.findByText('Nothing waiting')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Inbox items' })).not.toBeNull();
  });

  it('shows an error, and tries again', async () => {
    let up = false;
    startConsole(
      { ...operators, 'GET /v1/admin/inbox': () => (up ? page([row(reviewItem)]) : notFound) },
      LIST,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    expect(screen.queryByRole('table')).toBeNull();
    up = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Flow tips')).toBeTruthy();
  });

  it('shows more when the server has more', async () => {
    startConsole(
      {
        ...operators,
        'GET /v1/admin/inbox': () =>
          query('cursor')
            ? page([row(alertItem)])
            : page([row(reviewItem)], '01928c6e-0000-7000-8000-000000000011'),
      },
      LIST,
    );
    await screen.findByText('Flow tips');
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Mail queue is slow')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});

describe('Inbox item', () => {
  it('opens an item the shell has no screen for, with its detail; Back keeps the filters', async () => {
    startConsole(
      {
        ...operators,
        'GET /v1/admin/inbox': () => page([row(reviewItem), row(alertItem)]),
        [itemRoute(alertItem)]: () => ({ body: alertItem }),
      },
      `${LIST}?kind=alert`,
    );
    fireEvent.click(await screen.findByText('IN-ALR01'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mail queue is slow' }),
    ).toBeTruthy();
    expect(window.location.search).toContain(`item=${alertItem.id}`);
    expect(screen.getByRole('region', { name: 'Details' }).textContent).toContain('"waiting": 42');
    fireEvent.click(screen.getByRole('button', { name: 'All items' }));
    expect(await screen.findByText('IN-ALR01')).toBeTruthy();
    expect(window.location.search).toBe('?kind=alert');
  });

  it('shows the product’s panel for its own kind under the facts; the panel’s action re-reads the item', async () => {
    const seen: InboxPanelProps[] = [];
    let item = noteReview;
    startConsole(
      {
        ...operators,
        [itemRoute(noteReview)]: () => ({ body: item }),
        'POST /v1/admin/notes/keep': () => {
          item = { ...noteReview, status: 'resolved', resolvedAt: noteReview.createdAt };
          return { body: { ok: true } };
        },
      },
      `${LIST}?item=${noteReview.id}`,
      { inboxKinds: { note_review: { Panel: notePanel(seen) } } },
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'A note to check' })).toBeTruthy();
    const panel = screen.getByRole('region', { name: 'The note' });
    expect(seen.at(-1)?.item.id).toBe(noteReview.id);
    // Beside BuffCore's facts and the detail its module wrote, after the one and before the other.
    const facts = screen.getByText('note:n1');
    const detail = screen.getByRole('region', { name: 'Details' });
    expect(facts.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(panel.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(within(panel).getByRole('button', { name: 'Keep the note' }));
    await waitFor(() => expect(seen.at(-1)?.item.status).toBe('resolved'));
    expect(screen.queryByRole('button', { name: 'Keep the note' })).toBeNull();
    expect(screen.getAllByText('Resolved').length).toBeGreaterThan(0);
  });

  it('shows no panel on a kind the product gives none for', async () => {
    const seen: InboxPanelProps[] = [];
    startConsole(
      { ...operators, [itemRoute(alertItem)]: () => ({ body: alertItem }) },
      `${LIST}?item=${alertItem.id}`,
      { inboxKinds: { note_review: { Panel: notePanel(seen) } } },
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mail queue is slow' }),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'The note' })).toBeNull();
    expect(seen).toEqual([]);
    expect(screen.getByRole('region', { name: 'Details' }).textContent).toContain('"waiting": 42');
  });

  it('says so when the item is not there, and tries again', async () => {
    let found = false;
    startConsole(
      { ...operators, [itemRoute(alertItem)]: () => (found ? { body: alertItem } : notFound) },
      `${LIST}?item=${alertItem.id}`,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    expect(screen.getByRole('button', { name: 'All items' })).toBeTruthy();
    found = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('alert:mail')).toBeTruthy();
  });

  it('assigns and unassigns, asking first and saying it is recorded', async () => {
    let assignee: string | null = null;
    const { handlers } = review();
    const api = startConsole(
      {
        ...handlers,
        [itemRoute(reviewItem)]: () => ({ body: { ...reviewItem, assigneeId: assignee } }),
        [`POST /v1/admin/inbox/${reviewItem.id}/assign`]: (body) => {
          assignee = (body as { assigneeId: string | null }).assigneeId;
          return { body: { ok: true } };
        },
      },
      REVIEW,
    );
    expect(await screen.findByText('Assigned to: Unassigned')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    let dialog = await screen.findByRole('dialog', { name: 'Assign IN-REV01 to you' });
    expect(within(dialog).getByText('IN-REV01 is assigned to you.')).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    // Cancel changes nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(writes(api, 'POST')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign to me' }));
    expect((await screen.findAllByText('IN-REV01 is assigned to you.')).length).toBeGreaterThan(0);
    expect(writes(api, 'POST').map((c) => c.body)).toEqual([{ assigneeId: ME }]);
    expect(await screen.findByText('Assigned to: You')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Unassign' }));
    dialog = await screen.findByRole('dialog', { name: 'Unassign IN-REV01' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unassign' }));
    expect(await screen.findByText('Assigned to: Unassigned')).toBeTruthy();
    expect(writes(api, 'POST').map((c) => c.body)).toEqual([
      { assigneeId: ME },
      { assigneeId: null },
    ]);
  });

  it('shows why an assignment was refused, in the dialog', async () => {
    const { handlers } = review();
    startConsole(
      {
        ...handlers,
        [`POST /v1/admin/inbox/${reviewItem.id}/assign`]: () =>
          refuse(
            'assignee_invalid',
            'inbox.errors.assigneeInvalid',
            "That person isn't an active operator, so they can't be assigned.",
            400,
          ),
      },
      REVIEW,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Assign to me' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign to me' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      "That person isn't an active operator",
    );
  });
});

describe('Set review', () => {
  it('shows each version in the set, the live one beside it, as JSON', async () => {
    const api = startConsole(review().handlers, REVIEW);
    expect(await screen.findByRole('heading', { level: 1, name: 'Flow tips' })).toBeTruthy();
    expect(await screen.findByText('Live now (version 2)')).toBeTruthy();
    expect(screen.getByText('In this set (version 3)')).toBeTruthy();
    expect(screen.getByText('New: nothing is live for this item yet')).toBeTruthy();
    expect(
      screen.getByRole('region', { name: 'Content of welcome, version 3' }).textContent,
    ).toContain('"text": "Welcome back to your flow"');
    expect(
      screen.getByRole('region', { name: 'Content of welcome, version 2' }).textContent,
    ).toContain('"text": "Welcome to your flow"');
    expect(screen.getByRole('region', { name: 'Content of daily, version 1' })).toBeTruthy();
    // The screen key goes with every read, for the audit log.
    expect(api.calls.find((c) => c.key === setRoute)?.headers['x-ape-screen']).toBe(
      'inbox.reviews',
    );
    expect(screen.getByText('2 items go live together.')).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('shows each version with the product’s renderer for its kind', async () => {
    startConsole(review().handlers, REVIEW, { contentKinds: tips, ...product });
    expect(await screen.findByText('Tip card: Welcome back to your flow')).toBeTruthy();
    expect(screen.getByText('Tip card: Welcome to your flow')).toBeTruthy();
    expect(screen.getByText('Tip card: Un consejo para hoy')).toBeTruthy();
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Tip · welcome' })).toBeTruthy();
  });

  it('shows the app beside the review, previewing this set’s drafts', async () => {
    const api = startConsole({ ...review().handlers, ...mintsTokens }, REVIEW, {
      appUrl: 'http://app.test',
    });
    const frame = (await screen.findByTitle('Preview of the app')) as HTMLIFrameElement;
    expect(within(screen.getByRole('complementary')).getByTitle('Preview of the app')).toBe(frame);
    // The token goes in the frame's name, the app's address stays clean.
    expect(frame.name).toBe('ape-preview:tok-1');
    expect(frame.src).toBe('http://app.test/');
    expect(writes(api, 'POST /v1/admin/preview-tokens').map((c) => c.body)).toEqual([
      { setId: SET_ID },
    ]);
  });

  it('shows no preview when the console has no app address', async () => {
    const api = startConsole({ ...review().handlers, ...mintsTokens }, REVIEW);
    await screen.findByText('Live now (version 2)');
    expect(screen.queryByTitle('Preview of the app')).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(writes(api, 'POST /v1/admin/preview-tokens')).toHaveLength(0);
  });

  it('says what publishing does the way the kind words it', async () => {
    const design = {
      ...set,
      kind: 'design',
      versions: set.versions.slice(0, 1).map((v) => ({ ...v, kind: 'design', key: 'notes-tip' })),
    };
    const { handlers } = review({ set: design, item: reviewItem });
    startConsole(handlers, REVIEW, designOptions);
    const publish = await screen.findByRole('button', { name: 'Approve and publish' });
    await waitFor(() => expect(publish).toHaveProperty('disabled', false));

    fireEvent.click(publish);
    const dialog = await screen.findByRole('dialog', { name: 'Approve and publish “Flow tips”' });
    expect(
      within(dialog).getByText(
        'This version becomes the approved design for these screens. Nobody using the app sees a change.',
      ),
    ).toBeTruthy();
    expect(within(dialog).queryByText(/People using the app get these versions/)).toBeNull();
  });

  it('a set of content and designs says what each does when published', async () => {
    const mixed = {
      ...set,
      versions: [
        ...set.versions.slice(0, 1),
        ...set.versions.slice(1).map((v) => ({ ...v, kind: 'design' })),
      ],
    };
    const { handlers } = review({ set: mixed, item: reviewItem });
    startConsole({ ...handlers, ...mintsTokens }, REVIEW, {
      ...designOptions,
      appUrl: 'http://app.test',
    });
    const publish = await screen.findByRole('button', { name: 'Approve and publish' });
    await waitFor(() => expect(publish).toHaveProperty('disabled', false));
    fireEvent.click(publish);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/People using the app get these versions/)).toBeTruthy();
    expect(within(dialog).getByText(/becomes the approved design/)).toBeTruthy();
  });

  it('says so when the set is not there, and tries again', async () => {
    let found = false;
    const { handlers } = review();
    startConsole({ ...handlers, [setRoute]: () => (found ? { body: set } : notFound) }, REVIEW);
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn');
    found = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Live now (version 2)')).toBeTruthy();
  });

  it('can’t approve a version that failed to load; trying again can', async () => {
    let up = false;
    const { handlers } = review();
    const route = Object.keys(handlers).find((k) => k.includes(FIRST)) as string;
    const read = handlers[route] as NonNullable<Handlers[string]>;
    startConsole(
      { ...handlers, [route]: (body, headers) => (up ? read(body, headers) : notFound) },
      REVIEW,
    );
    const publish = await screen.findByRole('button', { name: 'Approve and publish' });
    const daily = (await screen.findByRole('heading', { name: 'tip · daily' })).closest(
      'section',
    ) as HTMLElement;
    expect((await within(daily).findByRole('alert')).textContent).toContain('We couldn');
    // The other version still shows; the reviewer can't approve what they haven't seen.
    expect(await screen.findByText('Live now (version 2)')).toBeTruthy();
    expect(publish).toHaveProperty('disabled', true);
    up = true;
    fireEvent.click(within(daily).getByRole('button', { name: 'Try again' }));
    expect(await within(daily).findByRole('region')).toBeTruthy();
    expect(publish).toHaveProperty('disabled', false);
  });

  it('removes one item from the set, after asking', async () => {
    const { state, handlers } = review();
    const api = startConsole(
      {
        ...handlers,
        [`DELETE /v1/admin/content/sets/${SET_ID}/versions/${FIRST}`]: () => {
          state.set = { ...set, versions: set.versions.filter((v) => v.id !== FIRST) };
          return { body: { ok: true } };
        },
      },
      REVIEW,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Remove daily from the set' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove “daily” from the set' });
    expect(within(dialog).getByText('tip “daily” (Spanish) leaves “Flow tips”.')).toBeTruthy();
    expect(within(dialog).getByText(/Its draft stays on the item/)).toBeTruthy();
    expect(within(dialog).getByText(/Send the set back, then add the draft/)).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove from set' }));
    expect(await screen.findByText('“daily” was removed from the set.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'tip · daily' })).toBeNull());
    expect(screen.getByText('1 item goes live together.')).toBeTruthy();
    expect(writes(api, 'DELETE')).toHaveLength(1);
  });

  it('sends the set back with a note: sheet, then a dialog that says what happens', async () => {
    const { state, handlers } = review();
    const api = startConsole(
      {
        ...handlers,
        [`POST /v1/admin/content/sets/${SET_ID}/send-back`]: (body) => {
          state.set = { ...set, state: 'drafting', note: (body as { note: string }).note };
          state.item = resolved('sent_back');
          return { body: state.set };
        },
      },
      REVIEW,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Send back' }));
    const sheet = await screen.findByRole('dialog', { name: 'Send back for changes' });
    fireEvent.change(within(sheet).getByLabelText('Note'), {
      target: { value: ' Shorten the welcome ' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send “Flow tips” back' });
    expect(
      within(dialog).getByText('The set returns to drafting with your note: “Shorten the welcome”'),
    ).toBeTruthy();
    expect(within(dialog).getByText(/This review closes/)).toBeTruthy();
    // Nothing is sent until the dialog is confirmed.
    expect(writes(api, 'POST /v1/admin/content')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    expect(await screen.findByText('“Flow tips” was sent back.')).toBeTruthy();
    expect(writes(api, 'POST /v1/admin/content').map((c) => c.body)).toEqual([
      { note: 'Shorten the welcome' },
    ]);
    // The page follows: sent back, with the note, and nothing left to approve.
    expect(await screen.findByText('Not waiting for review')).toBeTruthy();
    expect(screen.getByText('Shorten the welcome')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).toBeNull();
  });

  it('approves and publishes: the dialog says what goes live and that roll back undoes it', async () => {
    const { state, handlers } = review();
    const api = startConsole(
      {
        ...handlers,
        [`POST /v1/admin/content/sets/${SET_ID}/publish`]: () => {
          state.set = publishedSet;
          state.item = resolved('published');
          return { body: publishedSet };
        },
      },
      REVIEW,
      { contentKinds: tips, ...product },
    );
    await screen.findByText('Tip card: Welcome back to your flow');
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve and publish “Flow tips”' });
    expect(within(dialog).getByText('2 items go live together.')).toBeTruthy();
    expect(
      within(dialog).getByText('Tip “welcome” (English): version 3 replaces live version 2.'),
    ).toBeTruthy();
    expect(
      within(dialog).getByText('Tip “daily” (Spanish): version 1 goes live for the first time.'),
    ).toBeTruthy();
    expect(
      within(dialog).getByText('People using the app get these versions as soon as you approve.'),
    ).toBeTruthy();
    expect(within(dialog).getByText(/Roll the set back while it is still live/)).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();

    // Cancel sends nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(writes(api, 'POST /v1/admin/content')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Approve and publish',
      }),
    );
    expect(await screen.findByText('“Flow tips” is live.')).toBeTruthy();
    expect(writes(api, 'POST /v1/admin/content')).toHaveLength(1);
    // Published: the review item resolved, and roll back is on offer while it is live.
    expect(await screen.findByRole('button', { name: 'Roll back' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve and publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Assign to me' })).toBeNull();
    expect(screen.getByText(/Everything in this set is live/)).toBeTruthy();
  });

  it('lists a long set’s first items in the publish dialog, then how many more', async () => {
    const many = {
      ...set,
      versions: Array.from({ length: 10 }, (_, i) => ({
        ...(set.versions[1] as (typeof set.versions)[number]),
        id: `01928c6e-0000-7000-8000-${String(900 + i).padStart(12, '0')}`,
        key: `tip-${i}`,
      })),
    };
    const { handlers } = review({ set: many, item: reviewItem });
    const versionRoutes = Object.fromEntries(
      many.versions.map((v) => [
        `GET /v1/admin/content/items/${v.itemId}/versions/${v.id}`,
        () => ({ body: { ...v, content: { text: v.key } } }),
      ]),
    );
    startConsole({ ...handlers, ...versionRoutes }, REVIEW);
    await screen.findAllByRole('region');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Approve and publish' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('10 items go live together.')).toBeTruthy();
    expect(within(dialog).getAllByText(/goes live for the first time/)).toHaveLength(8);
    expect(within(dialog).getByText('…and 2 more items.')).toBeTruthy();
  });

  it('shows why a publish was refused, and lets the reviewer try again', async () => {
    let refused = true;
    const { state, handlers } = review();
    startConsole(
      {
        ...handlers,
        [`POST /v1/admin/content/sets/${SET_ID}/publish`]: () => {
          if (refused)
            return refuse(
              'set_state',
              'content.errors.setState.rolled_back',
              "This set was rolled back, so it can't change.",
            );
          state.set = publishedSet;
          return { body: publishedSet };
        },
      },
      REVIEW,
    );
    await screen.findByText('Live now (version 2)');
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve and publish' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      "This set was rolled back, so it can't change.",
    );
    refused = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve and publish' }));
    expect(await screen.findByRole('button', { name: 'Roll back' })).toBeTruthy();
  });

  it('rolls a published set back, asking first, while it is still live', async () => {
    const { state, handlers } = review({ set: publishedSet, item: resolved('published') });
    const api = startConsole(
      {
        ...handlers,
        [`POST /v1/admin/content/sets/${SET_ID}/roll-back`]: () => {
          state.set = { ...publishedSet, state: 'rolled_back' };
          return { body: state.set };
        },
      },
      REVIEW,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog', { name: 'Roll back “Flow tips”' });
    expect(within(dialog).getByText('2 items go back to what was live before.')).toBeTruthy();
    expect(within(dialog).getByText(/can’t be published again/)).toBeTruthy();
    expect(within(dialog).getByText('Recorded in the audit log.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back' }));
    expect(await screen.findByText('“Flow tips” was rolled back.')).toBeTruthy();
    expect(writes(api, 'POST /v1/admin/content')).toHaveLength(1);
    expect(await screen.findByText(/Nothing from this set is live now/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });

  it('opens the preview again once the set changes, so it shows what is live now', async () => {
    const { state, handlers } = review({ set: publishedSet, item: resolved('published') });
    const api = startConsole(
      {
        ...handlers,
        ...mintsTokens,
        [`POST /v1/admin/content/sets/${SET_ID}/roll-back`]: () => {
          state.set = { ...publishedSet, state: 'rolled_back' };
          return { body: state.set };
        },
      },
      REVIEW,
      { appUrl: 'http://app.test' },
    );
    const before = await screen.findByTitle('Preview of the app');
    fireEvent.click(await screen.findByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog', { name: 'Roll back “Flow tips”' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back' }));
    await screen.findByText(/Nothing from this set is live now/);
    // A new frame loads the app again (with the token it has: it is still good), so the app reads
    // what is live now instead of keeping the rolled-back drafts on screen.
    const after = (await screen.findByTitle('Preview of the app')) as HTMLIFrameElement;
    expect(after).not.toBe(before);
    expect(after.name).toBe('ape-preview:tok-1');
    expect(writes(api, 'POST /v1/admin/preview-tokens')).toHaveLength(1);
  });

  it('shows why a roll back was refused when something newer went live meanwhile', async () => {
    const { handlers } = review({ set: publishedSet, item: resolved('published') });
    startConsole(
      {
        ...handlers,
        [`POST /v1/admin/content/sets/${SET_ID}/roll-back`]: () =>
          refuse(
            'roll_back_stale',
            'content.errors.rollBackStale',
            "Something newer has gone live since this set was published, so it can't be rolled back.",
          ),
      },
      REVIEW,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Roll back' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Roll back' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'Something newer has gone live since this set was published',
    );
  });

  it('offers no roll back once something newer is live', async () => {
    const newer = {
      ...publishedSet,
      versions: publishedSet.versions.map((v) => ({ ...v, liveVersionId: DRAFT })),
    };
    const { handlers } = review({ set: newer, item: resolved('published') });
    startConsole(handlers, REVIEW);
    expect(await screen.findByText(/so this set can’t be rolled back/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Roll back' })).toBeNull();
  });
});

describe('Inbox in other languages', () => {
  it('speaks Spanish, dialogs included', async () => {
    localStorage.setItem('ape.admin.locale', 'es');
    const { handlers } = review();
    startConsole(handlers, LIST, { contentKinds: tips, ...product });
    expect(await screen.findByRole('heading', { level: 1, name: 'Revisiones' })).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Elementos de la bandeja' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Consola' }).textContent).toContain('Bandeja');
    fireEvent.click(screen.getByText('IN-REV01'));
    expect(await screen.findByText('En vivo ahora (versión 2)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Consejo · welcome' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar y publicar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Aprobar y publicar “Flow tips”' });
    expect(
      within(dialog).getByText(
        'Consejo “welcome” (inglés): la versión 3 reemplaza a la versión 2, que está en vivo.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText('Queda guardado en el registro de auditoría.')).toBeTruthy();
  });

  it('says in Spanish that publishing a design approves it', async () => {
    localStorage.setItem('ape.admin.locale', 'es');
    const design = {
      ...set,
      kind: 'design',
      versions: set.versions.slice(0, 1).map((v) => ({ ...v, kind: 'design' })),
    };
    startConsole(review({ set: design, item: reviewItem }).handlers, REVIEW, designOptions);
    const publish = await screen.findByRole('button', { name: 'Aprobar y publicar' });
    await waitFor(() => expect(publish).toHaveProperty('disabled', false));
    fireEvent.click(publish);
    expect(
      within(await screen.findByRole('dialog')).getByText(
        'Esta versión pasa a ser el diseño aprobado de estas pantallas. Quienes usan la app no ven ningún cambio.',
      ),
    ).toBeTruthy();
  });

  it('en-XA leaves no plain English on any Inbox screen', async () => {
    localStorage.setItem('ape.admin.locale', 'en-XA');
    const data = [
      'playground',
      'Olivia Owner',
      'owner@example.test',
      'Max Member',
      'English',
      'Spanish',
      'español',
      // The console's languages, each named in its own words.
      ...CONSOLE_LANGUAGES.map(
        (code) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code,
      ),
      'IN-REV01',
      'IN-ALR01',
      'CS-0001',
      'Flow tips',
      'Mail queue is slow',
      'alert',
      'alert:mail',
      'content_set:',
      SET_ID,
      'setId',
      'displayId',
      'versions',
      'queue',
      'mail',
      'waiting',
      'welcome',
      'daily',
      'text',
      'Welcome to your flow',
      'Welcome back to your flow',
      'Un consejo para hoy',
      ...[reviewItem, alertItem, set].map((x) => formatDateTime('en-XA', x.createdAt)),
    ];
    const { handlers } = review();
    const all = {
      ...handlers,
      'GET /v1/admin/inbox': () => page([row(reviewItem), row(alertItem)]),
      [itemRoute(alertItem)]: () => ({ body: alertItem }),
    };
    const screens = [
      [LIST, 'IN-ALR01'],
      [`${LIST}?item=${alertItem.id}`, 'alert:mail'],
      [REVIEW, /Un consejo para hoy/],
    ] as const;
    for (const [path, ready] of screens) {
      startConsole(all, path, { contentKinds: { tip: { label: 'tips.kind' } }, ...product });
      await screen.findAllByText(ready);
      await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
      expect(plainEnglish(document.body, data)).toEqual([]);
      cleanup();
    }
  });

  it('ar-XB mirrors the page and uses logical start and end only', async () => {
    localStorage.setItem('ape.admin.locale', 'ar-XB');
    startConsole(review().handlers, REVIEW);
    await screen.findAllByRole('region');
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.body.innerHTML).not.toMatch(
      /(margin|padding|border)-(left|right)|text-align: ?(left|right)|(?:^|[ ;"])(left|right):/,
    );
  });
});
