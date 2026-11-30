// Safety, Support and Alerts wired to their routes (v0.6 S18): lists in the server's
// order, names where the routes give IDs (an account's holder only on audited pages), the
// product's panel, and every decision, close and approval asked first.
import { getAccount } from '@buffcore/contracts/identity';
import {
  closeReport,
  decideInboxFlag,
  getInboxItem,
  listInbox,
  listReports,
  replyToReport,
} from '@buffcore/contracts/inbox';
import { adminListProfiles } from '@buffcore/contracts/profiles';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InboxPanelProps as PanelProps } from '../../admin-context.ts';
import { operators } from '../../test/inbox.tsx';
import { account, profile, query, row, startConsole, urls } from '../../test/people.tsx';
import {
  AT,
  answer,
  decidedFlag,
  flagItem,
  highFlag,
  key,
  lowFlag,
  paged,
  replyItem,
  report,
  reportItem,
  reportRow,
} from '../../test/queue.tsx';

const row0 = ({ detail: _d, note: _n, ...rest }: typeof highFlag) => rest;
const ACCOUNT = key(getAccount, { accountId: account.id });
const PROFILES = key(adminListProfiles);
const names = {
  ...operators,
  [ACCOUNT]: () => answer(getAccount, account),
  [PROFILES]: () => paged(adminListProfiles, [row(profile)]),
};
const dialog = () => screen.getByRole('dialog');
/** The query of the latest call to this path. */
const asked = (path: string, name: string) =>
  new URL(
    urls.findLast((u) => new URL(u).pathname === path) ?? 'http://x',
    'http://x',
  ).searchParams.get(name);
const audited = () => screen.queryByRole('note')?.textContent;
const okDialog = (name: string) => fireEvent.click(within(dialog()).getByRole('button', { name }));

describe('Inbox › Safety', () => {
  it('lists open flags in Safety’s order, by profile name, without opening any account', async () => {
    const api = startConsole(
      { ...names, [key(listInbox)]: () => paged(listInbox, [row0(highFlag), row0(lowFlag)]) },
      '/inbox/safety',
      { features: ['profiles'] },
    );
    expect(await screen.findByText('A note matched the test phrase')).toBeTruthy();
    expect(await screen.findByText('Zoe Learner')).toBeTruthy();
    expect(screen.getByText('No one in particular')).toBeTruthy();
    expect(screen.getAllByText('Unassigned')).toHaveLength(2);
    const asked = new URL(urls.find((u) => u.includes('/v1/admin/inbox?')) ?? '', 'http://x');
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      kind: 'flag',
      status: 'open',
      order: 'severity',
    });
    // The list is offered to machines and never names a person: no audited read behind it.
    expect(api.calls.some((c) => c.key === ACCOUNT)).toBe(false);
    expect(audited()).toBeUndefined();

    fireEvent.click(screen.getByRole('tab', { name: 'Decided' }));
    await waitFor(() => expect(query('status')).toBe('resolved'));
    expect(query('order')).toBe('newest');
    expect(window.location.search).toBe('?tab=closed');
  });

  it('opens a flag: recorded, the product’s panel, the holder by name; deciding needs a note and asks first', async () => {
    const seen: PanelProps[] = [];
    const Panel = (props: PanelProps) => {
      seen.push(props);
      return <p>The moment in context</p>;
    };
    let decided = false;
    const api = startConsole(
      {
        ...names,
        [key(getInboxItem, { itemId: highFlag.id })]: () =>
          decided ? flagItem(decidedFlag) : flagItem(highFlag),
        [key(decideInboxFlag, { itemId: highFlag.id })]: () => {
          decided = true;
          return { body: { ok: true } };
        },
      },
      `/inbox/safety?item=${highFlag.id}`,
      { features: ['profiles'], inboxKinds: { flag: { Panel } } },
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'A note matched the test phrase' }),
    ).toBeTruthy();
    expect(audited()).toBe('This view is recorded in the audit log.');
    expect(screen.getByText('The moment in context')).toBeTruthy();
    expect(seen.at(-1)?.item.id).toBe(highFlag.id);
    expect(await screen.findByText('Mia Member · Zoe Learner')).toBeTruthy();
    expect(screen.getByText('test_phrase')).toBeTruthy();

    const close = screen.getByRole('button', { name: 'Close the flag' }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Resolved/ }));
    expect(close.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: '  Called the parent.  ' },
    });
    fireEvent.click(close);
    // Asked first: nothing is sent until the person says so.
    expect(within(dialog()).getByText('Close IN-FLG001 as Resolved?')).toBeTruthy();
    const decide = key(decideInboxFlag, { itemId: highFlag.id });
    expect(api.calls.some((c) => c.key === decide)).toBe(false);
    okDialog('Close as Resolved');
    expect(await screen.findByText('IN-FLG001 is closed as Resolved.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === decide)?.body).toEqual({
      decision: 'resolved',
      note: 'Called the parent.',
    });
    expect(await screen.findByText('Looked at it; nothing to do.')).toBeTruthy();
  });

  it('shows what was reported on a flag a report raised, when the product has no panel', async () => {
    startConsole(
      {
        ...names,
        [key(getInboxItem, { itemId: highFlag.id })]: () =>
          flagItem({ ...highFlag, profileId: null, detail: { type: 'report' } }, { report }),
      },
      `/inbox/safety?item=${highFlag.id}`,
    );
    expect(await screen.findByText('The title disappears when I go back.')).toBeTruthy();
    expect(screen.getByText('A reported problem')).toBeTruthy();
    expect(await screen.findByText('Mia Member')).toBeTruthy();
  });
});

describe('Inbox › Support', () => {
  const support = {
    ...names,
    [key(listReports)]: () => paged(listReports, [reportRow]),
    [key(listInbox)]: () => paged(listInbox, [row0(replyItem)]),
    [key(getInboxItem, { itemId: reportItem.id })]: () => flagItem(reportItem, { report }),
  };

  it('lists open reports oldest first with the waiting reply, naming no member', async () => {
    const api = startConsole(support, '/inbox/support', { features: ['automation'] });
    expect(await screen.findByText('Draft ready')).toBeTruthy();
    expect(screen.getByText('A member')).toBeTruthy();
    expect(screen.getAllByText('Problem')).toHaveLength(2);
    const asked = urls.find((u) => u.includes('/v1/admin/reports?')) ?? '';
    expect(asked).toContain('order=oldest');
    expect(asked).toContain('status=open');
    expect(api.calls.some((c) => c.key === ACCOUNT)).toBe(false);
  });

  it('opens a report (recorded): the member by name, the text, and the draft in Approvals', async () => {
    startConsole(support, `/inbox/support?item=${reportItem.id}`, { features: ['automation'] });
    expect(await screen.findByText('The title disappears when I go back.')).toBeTruthy();
    expect(audited()).toBe('This view is recorded in the audit log.');
    expect(await screen.findByText('Mia Member')).toBeTruthy();
    expect(screen.getByText('A session')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the draft reply (IN-DRF001)' }));
    await waitFor(() => expect(window.location.pathname).toBe('/automation/approvals'));
    expect(window.location.search).toBe(`?item=${replyItem.id}`);
  });

  it('closes a report without a reply: a note first, then asked first', async () => {
    let closed = false;
    const done = {
      ...reportItem,
      status: 'resolved' as const,
      resolvedAt: AT,
      resolvedBy: operators['GET /v1/admin/operators']().body.items[0]?.userId ?? null,
      resolution: 'closed',
      note: 'A duplicate of an earlier report.',
    };
    const api = startConsole(
      {
        ...support,
        [key(getInboxItem, { itemId: reportItem.id })]: () =>
          flagItem(closed ? done : reportItem, { report }),
        [key(closeReport, { itemId: reportItem.id })]: () => {
          closed = true;
          return { body: { ok: true } };
        },
      },
      `/inbox/support?item=${reportItem.id}`,
    );
    const button = (await screen.findByRole('button', {
      name: 'Close without a reply',
    })) as HTMLButtonElement;
    expect(screen.getByText(/drafting replies is switched off/)).toBeTruthy();
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'A duplicate of an earlier report.' },
    });
    fireEvent.click(button);
    const close = key(closeReport, { itemId: reportItem.id });
    expect(within(dialog()).getByText(/the person who reported it hears nothing/)).toBeTruthy();
    expect(api.calls.some((c) => c.key === close)).toBe(false);
    okDialog('Close without a reply');
    expect(await screen.findByText('IN-SUP001 is closed without a reply.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === close)?.body).toEqual({
      note: 'A duplicate of an earlier report.',
    });
    expect(await screen.findByText(/Closed without a reply by Olivia Owner/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close without a reply' })).toBeNull();
  });

  it('says why no draft waits, and sends a reply written by hand, asked first', async () => {
    let replied = false;
    const kept = { ...reportItem, detail: { category: 'problem', noDraft: 'kept' } };
    const done = {
      ...kept,
      status: 'resolved' as const,
      resolvedAt: AT,
      resolvedBy: operators['GET /v1/admin/operators']().body.items[0]?.userId ?? null,
      resolution: 'replied',
    };
    const api = startConsole(
      {
        ...support,
        [key(getInboxItem, { itemId: reportItem.id })]: () =>
          flagItem(replied ? done : kept, { report }),
        [key(replyToReport, { itemId: reportItem.id })]: () => {
          replied = true;
          return { body: { ok: true } };
        },
      },
      `/inbox/support?item=${reportItem.id}`,
    );
    expect(await screen.findByText(/keeps what people write in them away from AI/)).toBeTruthy();
    expect(await screen.findByText(/Emailed to Mia Member. Write it in Spanish/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Your reply'), { target: { value: '  Hola, Mia.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the reply' }));
    const send = key(replyToReport, { itemId: reportItem.id });
    expect(within(dialog()).getByText(/emailed to Mia Member, as you wrote it/)).toBeTruthy();
    expect(api.calls.some((c) => c.key === send)).toBe(false);
    okDialog('Send the reply');
    expect(await screen.findByText('Reply sent. IN-SUP001 is closed.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === send)?.body).toEqual({ text: 'Hola, Mia.' });
    expect(await screen.findByText(/Reply sent by Olivia Owner/)).toBeTruthy();
    expect(screen.queryByLabelText('Your reply')).toBeNull();
  });

  it('says in its own words when nobody is left to email, and keeps the report open', async () => {
    startConsole(
      {
        ...support,
        [key(replyToReport, { itemId: reportItem.id })]: () => ({
          status: 409,
          body: {
            code: 'reporter_unreachable',
            messageKey: 'inbox.errors.reporterUnreachable',
            message: 'Nobody who would get this reply can be emailed any more.',
          },
        }),
      },
      `/inbox/support?item=${reportItem.id}`,
    );
    fireEvent.change(await screen.findByLabelText('Your reply'), { target: { value: 'Hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the reply' }));
    okDialog('Send the reply');
    expect(
      await within(dialog()).findByText(/Nobody can be emailed this reply any more/),
    ).toBeTruthy();
    expect(screen.getByLabelText('Your reply')).toBeTruthy();
  });
});

describe('Inbox › Alerts', () => {
  const cap = {
    ...row0(highFlag),
    id: '01928c6e-0000-7000-8000-000000000a01',
    displayId: 'IN-ALR001',
    kind: 'alert',
    severity: undefined,
    subject: 'Daily cost cap reached: notes.title, 2026-10-12',
    ref: 'daily_cap:notes.title',
    accountId: null,
    profileId: null,
  };

  it('names the purpose and day in the reader’s words; opening one goes to its profile', async () => {
    startConsole({ [key(listInbox)]: () => paged(listInbox, [cap]) }, '/inbox/alerts', {
      features: ['ai'],
    });
    expect(await screen.findByText('Daily cap reached: notes.title')).toBeTruthy();
    expect(screen.getByText(/Spend on Oct 12, 2026 reached/)).toBeTruthy();
    expect(asked('/v1/admin/inbox', 'kind')).toBe('alert');
    fireEvent.click(screen.getByText('Daily cap reached: notes.title'));
    await waitFor(() => expect(window.location.pathname).toBe('/ai/profiles'));
    expect(window.location.search).toBe('?purpose=notes.title');
  });

  it('says a closed alert closed by itself', async () => {
    startConsole(
      {
        [key(listInbox)]: () =>
          paged(listInbox, [
            {
              ...cap,
              status: 'resolved',
              resolvedAt: AT,
              resolvedBy: 'system',
              resolution: 'next_day',
            },
          ]),
      },
      '/inbox/alerts?tab=closed',
      { features: ['ai'] },
    );
    expect(await screen.findByText(/^By itself/)).toBeTruthy();
    expect(asked('/v1/admin/inbox', 'status')).toBe('resolved');
  });
});
