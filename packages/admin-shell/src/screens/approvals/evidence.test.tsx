import { type Draft, getDraft, listDrafts } from '@buffcore/contracts/automation';
import { approveCall, rejectCall } from '@buffcore/contracts/rules';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminOptions } from '../../admin.tsx';
import { useAdmin } from '../../admin-context.ts';
import { renderIn } from '../../test/helpers.tsx';
import { operators } from '../../test/inbox.tsx';
import { startConsole } from '../../test/people.tsx';
import { AT, answer, draftRow, drafts, key, paged } from '../../test/queue.tsx';
import { ApprovalSheet } from './ApprovalSheet.tsx';
import { ApprovalsScene } from './scenes.tsx';
import type { ApprovalEvidenceProps, ApprovalRow } from './types.ts';

const note = '<img src=x onerror=alert(1)> **plain**';
const row: ApprovalRow = {
  id: 'a1',
  displayId: 'A-1',
  actionKey: 'sample.update',
  action: 'Update a setting',
  caller: { name: 'Alex', door: 'console' },
  askedAt: AT,
  rule: { do: 'approve' },
  ruleFields: [],
  fields: [{ key: 'value', label: 'Setting', value: 'Weekly' }],
  effects: ['Changes the setting.'],
  decided: null,
};
const noop = () => {};
const sheet = {
  row,
  roles: [],
  editing: null,
  onEdit: noop,
  onValue: noop,
  onApprove: noop,
  onDecline: noop,
  onClose: noop,
};
const data = { tab: 'waiting' as const, rows: [row], roles: [], open: row.id };
const handlers = (draft: Draft) => ({
  ...operators,
  [key(listDrafts)]: () => paged(listDrafts, [draftRow(draft)]),
  [key(getDraft, { itemId: draft.id })]: () => answer(getDraft, draft),
});
const start = (draft = drafts.reply, approvalEvidence?: AdminOptions['approvalEvidence']) =>
  startConsole(handlers(draft), `/automation/approvals?item=${draft.id}`, {
    features: ['automation'],
    approvalEvidence,
  });

describe('approval evidence and optional reasons', () => {
  it('has no evidence wrapper when absent, and puts a supplied panel after the effects', () => {
    const view = renderIn(<ApprovalSheet {...sheet} />);
    const before = within(screen.getByRole('dialog')).getByText('Changes the setting.')
      .parentElement?.nextElementSibling;
    expect(before?.textContent).toBe('What it asks');
    view.unmount();
    renderIn(
      <ApprovalsScene
        {...data}
        evidence={<section aria-label="Synthetic evidence">Evidence values</section>}
        decisionNote="Why"
      />,
    );
    const effects = screen.getByText('Changes the setting.').parentElement;
    expect(effects?.nextElementSibling).toBe(
      screen.getByRole('region', { name: 'Synthetic evidence' }),
    );
    expect(screen.getByLabelText('Reason')).toHaveProperty('value', 'Why');
  });

  it('controls an optional reason, and escapes saved reasons in approved and declined history', () => {
    const onDecisionNote = vi.fn();
    const view = renderIn(
      <ApprovalSheet {...sheet} decisionNote="" onDecisionNote={onDecisionNote} />,
    );
    const input = screen.getByLabelText('Reason');
    expect(input).toHaveProperty('required', false);
    fireEvent.change(input, { target: { value: note } });
    expect(onDecisionNote).toHaveBeenCalledWith(note);
    view.unmount();
    for (const resolution of ['approved', 'declined'] as const) {
      const history = renderIn(
        <ApprovalsScene
          {...data}
          rows={[
            {
              ...row,
              decided: { resolution, by: 'Alex', at: AT, decisionNote: note },
            },
          ]}
        />,
      );
      expect(screen.getByText(note)).toBeTruthy();
      expect(screen.getByText(note).querySelector('img, script, strong')).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Reason' })).toBeNull();
      history.unmount();
    }
  });

  it('mounts only a matching live panel, with exact authorized fields/id and the existing API', async () => {
    const seen = vi.fn();
    function Evidence(props: ApprovalEvidenceProps) {
      seen(props, useAdmin().api);
      return <span>Product evidence</span>;
    }
    const wrong = vi.fn(() => <span>Wrong panel</span>);
    start(drafts.reply, { [drafts.reply.action]: Evidence, unrelated: wrong });
    expect(await screen.findByText('Product evidence')).toBeTruthy();
    const call = seen.mock.calls.at(-1);
    if (!call) throw new Error('Evidence did not render');
    const [props, api] = call;
    expect(Object.keys(props).sort()).toEqual(['actionKey', 'fields', 'id']);
    expect(props).toEqual({
      id: drafts.reply.id,
      actionKey: drafts.reply.action,
      fields: [
        { key: 'body.text', label: 'Text', value: 'Hola, gracias por avisarnos.' },
        { key: 'body.urgent', label: 'urgent', value: 'false' },
      ],
    });
    expect(api.call).toBeTypeOf('function');
    expect(wrong).not.toHaveBeenCalled();
  });

  it('does not mount an unrelated panel', async () => {
    const panel = vi.fn(() => <span>Evidence content</span>);
    start(drafts.reply, { unrelated: panel });
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(panel).not.toHaveBeenCalled();
  });

  it('never mounts evidence when the opened read is refused', async () => {
    const panel = vi.fn(() => <span>Evidence content</span>);
    startConsole(
      {
        ...handlers(drafts.reply),
        [key(getDraft, { itemId: drafts.reply.id })]: () => ({
          status: 403,
          body: {
            code: 'forbidden',
            messageKey: 'tests.refusedRead',
            message: 'Refused opened read',
          },
        }),
      },
      `/automation/approvals?item=${drafts.reply.id}`,
      {
        features: ['automation'],
        approvalEvidence: { [drafts.reply.action]: panel },
      },
    );
    expect(await screen.findByText('Refused opened read')).toBeTruthy();
    expect(panel).not.toHaveBeenCalled();
  });

  it.each(['approve', 'reject', 'edited', 'blank'] as const)(
    'live %s sends the note only after confirmation, outside the action body',
    async (kind) => {
      const route = kind === 'reject' ? rejectCall : approveCall;
      const routeKey = key(route, { itemId: drafts.reply.id });
      const api = startConsole(
        {
          ...handlers(drafts.reply),
          [routeKey]: () => ({
            body: {
              resolution:
                kind === 'reject' ? 'rejected' : kind === 'edited' ? 'edited' : 'approved',
            },
          }),
        },
        `/automation/approvals?item=${drafts.reply.id}`,
        { features: ['automation'] },
      );
      const reason = await screen.findByLabelText('Reason');
      fireEvent.change(reason, { target: { value: kind === 'blank' ? '  ' : `  ${note}  ` } });
      if (kind === 'edited') {
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Edited' } });
      }
      const button =
        kind === 'reject' ? 'Decline' : kind === 'edited' ? 'Approve with my edits' : 'Approve';
      fireEvent.click(screen.getByRole('button', { name: button }));
      expect(api.calls.some((call) => call.key === routeKey)).toBe(false);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: button }));
      await waitFor(() => expect(api.calls.some((call) => call.key === routeKey)).toBe(true));
      expect(api.calls.find((call) => call.key === routeKey)?.body).toEqual({
        ...(kind === 'blank' ? {} : { decisionNote: note }),
        ...(kind === 'edited' ? { body: { text: 'Edited', urgent: false } } : {}),
      });
    },
  );

  it('live decided drawer shows saved reason as text, beside who decided', async () => {
    const finished: Draft = {
      ...drafts.reply,
      status: 'resolved',
      resolution: 'rejected',
      resolvedBy: drafts.reply.caller.id,
      resolvedAt: AT,
      decisionNote: note,
    };
    startConsole(handlers(finished), `/automation/approvals?tab=closed&item=${finished.id}`, {
      features: ['automation'],
    });
    expect(await screen.findByText(note)).toBeTruthy();
    expect(screen.getByText(/Declined by/)).toBeTruthy();
    expect(document.querySelector('img, script')).toBeNull();
    expect(screen.queryByLabelText('Reason')).toBeNull();
  });
});
