// Automation › Approvals wired to its routes (E5), answers checked against the routes' schemas:
// who asked by name and through which door, why each waits in words, an opened call's input (an
// audited read), an edit, approving and declining each asked first and sent only on a yes.
import { getDraft, listDrafts } from '@buffcore/contracts/automation';
import { listApiKeys } from '@buffcore/contracts/connect';
import { approveCall, listRules, rejectCall } from '@buffcore/contracts/rules';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { owner } from '../../test/helpers.tsx';
import { operators } from '../../test/inbox.tsx';
import { startConsole, urls } from '../../test/people.tsx';
import { AT, answer, draftRow, drafts, KEY_ID, key, paged, reportItem } from '../../test/queue.tsx';

const dialog = () => screen.getByRole('dialog');
const okDialog = (name: string) => fireEvent.click(within(dialog()).getByRole('button', { name }));
const asked = (name: string) =>
  new URL(
    urls.findLast((u) => new URL(u).pathname === '/v1/admin/automation/drafts') ?? 'http://x',
  ).searchParams.get(name);

const keys = {
  [key(listApiKeys)]: () =>
    answer(listApiKeys, {
      items: [
        {
          id: KEY_ID,
          kind: 'api',
          name: 'Nightly script',
          prefix: 'sk_api_ab',
          operatorId: drafts.reply.caller.id,
          roles: ['owner'],
          status: 'active',
          createdAt: AT,
          expiresAt: AT,
          lastUsedAt: null,
          revokedAt: null,
        },
      ],
    }),
};
const rules = {
  [key(listRules)]: () =>
    answer(listRules, {
      items: [
        {
          action: 'inbox.reply_to_report',
          title: 'Reply to a report',
          risk: 'high',
          alwaysHuman: false,
          rules: [],
          defaults: [],
          changedAt: null,
          changedBy: null,
          fields: [{ key: 'body.text', type: 'text' }],
        },
      ],
    }),
};
const both = {
  ...operators,
  ...keys,
  ...rules,
  [key(listDrafts)]: () => paged(listDrafts, [draftRow(drafts.reply), draftRow(drafts.pause)]),
  [key(getDraft, { itemId: drafts.reply.id })]: () => answer(getDraft, drafts.reply),
  [key(getDraft, { itemId: drafts.pause.id })]: () => answer(getDraft, drafts.pause),
};
const features = { features: ['automation', 'api-keys'] };

describe('Automation › Approvals', () => {
  it('lists who asked by name and door, and why each waits; never an ID', async () => {
    startConsole(both, '/automation/approvals', features);
    expect(await screen.findByText('Nightly script')).toBeTruthy();
    expect(screen.getByText('An MCP client')).toBeTruthy();
    expect(screen.getByText('AI assistant, for Max Member')).toBeTruthy();
    expect(
      screen.getByText('For machines and agents: waits for Owner, who may edit it first.'),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain(KEY_ID);
    expect(asked('status')).toBe('open');
    fireEvent.click(screen.getByRole('tab', { name: 'Decided' }));
    await waitFor(() => expect(asked('status')).toBe('resolved'));
  });

  it('approves with edits after asking; only the edited text changes, and it runs as who asked', async () => {
    const approve = key(approveCall, { itemId: drafts.reply.id });
    const api = startConsole(
      { ...both, [approve]: () => answer(approveCall, { resolution: 'edited' }) },
      '/automation/approvals',
      features,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open Reply to a report' }));
    expect(await screen.findByText('Emails the reply in Spanish.')).toBeTruthy();
    expect(window.location.search).toBe(`?item=${drafts.reply.id}`);
    // The report's ID is left out; editing offers the body's text alone.
    expect(document.body.textContent).not.toContain(reportItem.id);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Hola, ya está.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve with my edits' }));
    expect(
      within(dialog()).getByText('It runs with your edits, not as it was asked.'),
    ).toBeTruthy();
    expect(api.calls.some((c) => c.key === approve)).toBe(false);
    okDialog('Approve with my edits');
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(api.calls.find((c) => c.key === approve)?.body).toEqual({
      body: { text: 'Hola, ya está.', urgent: false },
    });
  });

  it('shows a refusal in the question: who asked is gone', async () => {
    const approve = key(approveCall, { itemId: drafts.pause.id });
    const api = startConsole(
      {
        ...both,
        [approve]: () => ({
          status: 409,
          body: {
            code: 'requester_gone',
            messageKey: 'rules.errors.requesterGone',
            message: 'Whoever asked for this is gone.',
          },
        }),
      },
      `/automation/approvals?item=${drafts.pause.id}`,
      features,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(within(dialog()).getByText(/Approved, it runs as An MCP client/)).toBeTruthy();
    okDialog('Approve');
    expect(await within(dialog()).findByText('Whoever asked for this is gone.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === approve)?.body).toEqual({});
  });

  it('declines after asking', async () => {
    const reject = key(rejectCall, { itemId: drafts.pause.id });
    const api = startConsole(
      { ...both, [reject]: () => answer(rejectCall, { resolution: 'rejected' }) },
      `/automation/approvals?item=${drafts.pause.id}`,
      features,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(api.calls.some((c) => c.key === reject)).toBe(false);
    okDialog('Decline');
    await waitFor(() => expect(api.calls.filter((c) => c.key === reject)).toHaveLength(1));
  });
});

describe('Automation › Approvals for a rule’s approvers', () => {
  /** A call a rule held for Support, and the console as operators who aren't Owners. */
  const forSupport = {
    ...drafts.pause,
    heldBy: { do: 'approve' as const, approvers: ['support'] },
  };
  const as = (roles: string[], approves: boolean) => ({
    'GET /v1/me': () => ({
      body: { ...owner, operator: { roles, needsTwoFactor: false, approves } },
    }),
  });
  const catalogs = [{ en: { 'admin.roles.support': 'Support' } }];
  const rail = () =>
    within(screen.getByRole('navigation', { name: 'Console' }))
      .getAllByRole('button')
      .map((b) => b.textContent);

  it('opens to a Support approver, who approves from it as an Owner would', async () => {
    const approve = key(approveCall, { itemId: forSupport.id });
    const api = startConsole(
      {
        ...as(['support'], true),
        [key(listDrafts)]: () => paged(listDrafts, [draftRow(forSupport)]),
        [key(getDraft, { itemId: forSupport.id })]: () => answer(getDraft, forSupport),
        [approve]: () => answer(approveCall, { resolution: 'approved' }),
      },
      '/automation/approvals',
      { ...features, catalogs },
    );
    // Why it waits names Support by its name, though an approver can't read the operators list.
    expect(await screen.findByText(/waits for Owner or Support/)).toBeTruthy();
    expect(rail()).toContain('Approvals');
    fireEvent.click(screen.getByRole('button', { name: 'Open Pause a profile' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(api.calls.some((c) => c.key === approve)).toBe(false);
    okDialog('Approve');
    await waitFor(() => expect(api.calls.filter((c) => c.key === approve)).toHaveLength(1));
  });

  it('is neither shown nor opened to an operator no rule names', async () => {
    startConsole(as(['content'], false), '/automation/approvals', { ...features, catalogs });
    expect(await screen.findByText('You can’t open this screen')).toBeTruthy();
    expect(rail()).not.toContain('Approvals');
    expect(urls.some((u) => new URL(u).pathname.startsWith('/v1/admin/automation'))).toBe(false);
  });
});
