// Approvals, the rules editor, failed jobs and the audit log's requester (E5, a prototype): each
// view's states, its buttons, and the rules in words. English, Spanish and en-XA.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderIn } from '../../test/helpers.tsx';
import { AuditLogScene } from '../audit/scenes.tsx';
import { dropsOn } from '../jobs/DeadJobsView.tsx';
import { DeadJobsScene, DeadJobsView } from '../jobs/scenes.tsx';
import { RuleForm } from '../rules/RuleForm.tsx';
import { RuleSheet } from '../rules/RuleSheet.tsx';
import { RulesScene, RulesView } from '../rules/scenes.tsx';
import type { RuleAction, RulesData } from '../rules/types.ts';
import { ApprovalSheet } from './ApprovalSheet.tsx';
import { ApprovalsScene, ApprovalsView } from './scenes.tsx';
import type { ApprovalRow, ApprovalsData } from './types.ts';

const roles = [
  { key: 'owner', title: 'Owner' },
  { key: 'support', title: 'Support' },
];
const amount = [{ key: 'body.amount', label: 'Amount', type: 'number' as const }];
const refund: ApprovalRow = {
  id: 'a1',
  displayId: 'A-1',
  action: 'Refund a payment',
  actionKey: 'billing.refund',
  caller: { name: 'Desk assistant', door: 'mcp', for: 'Dee Okafor' },
  askedAt: '2026-10-22T08:41:00.000Z',
  rule: { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] },
  ruleFields: amount,
  fields: [{ key: 'amount', label: 'Amount', value: '$140.00' }],
  effects: ['Refunds $140.00.'],
  decided: null,
};
const reply: ApprovalRow = {
  ...refund,
  id: 'a2',
  action: 'Reply to a report',
  caller: { name: 'Support replies', door: 'agent' },
  rule: { who: ['agents'], do: 'approve', edit: true },
  fields: [{ key: 'text', label: 'Reply', value: 'Thanks', long: true }],
};
const data: ApprovalsData = { tab: 'waiting', roles, rows: [refund, reply] };
const sheet = {
  roles,
  editing: null,
  onEdit: () => {},
  onValue: () => {},
  onApprove: () => {},
  onDecline: () => {},
  onClose: () => {},
};
const again = (ui: ReactElement, locale?: string) => {
  cleanup();
  return renderIn(ui, locale);
};

describe('Approvals', () => {
  it('lists each held call: the action, who asked and through which door, and why', () => {
    const onOpen = vi.fn();
    renderIn(<ApprovalsView {...data} onTab={() => {}} onOpen={onOpen} />);
    expect(screen.getByText('AI assistant, for Dee Okafor')).toBeTruthy();
    expect(screen.getByText('AI agent')).toBeTruthy();
    expect(
      screen.getByText(
        'For anyone, when Amount is more than 100: waits for Owner or Support to approve it.',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Refund a payment' }));
    expect(onOpen).toHaveBeenCalledWith(refund);
    again(<ApprovalsView {...data} rows={[]} onTab={() => {}} onOpen={() => {}} />);
    expect(screen.getByText(/Nothing waits for you/)).toBeTruthy();
  });

  it('opens one: approve or decline, and edit only where its rule allows', () => {
    const onApprove = vi.fn();
    const onEdit = vi.fn();
    renderIn(<ApprovalSheet {...sheet} row={refund} onApprove={onApprove} />);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByText(/runs as Desk assistant, who asked/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onApprove).toHaveBeenCalled();
    again(<ApprovalSheet {...sheet} row={reply} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalled();
    const onValue = vi.fn();
    again(<ApprovalSheet {...sheet} row={reply} editing={{}} onValue={onValue} />);
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Thank you' } });
    expect(onValue).toHaveBeenCalledWith('text', 'Thank you');
    expect(screen.getByRole('button', { name: 'Approve with my edits' })).toBeTruthy();
    again(<ApprovalSheet {...sheet} row={refund} editing={{}} />);
    expect(screen.getByRole('textbox', { name: 'Amount' })).toBeTruthy();
  });

  it('says who approved a decided call, and that it ran as who asked', () => {
    const at = '2026-10-21T14:20:00.000Z';
    renderIn(
      <ApprovalSheet
        {...sheet}
        row={{ ...refund, decided: { resolution: 'approved', by: 'Marco Bellini', at } }}
      />,
    );
    expect(screen.getByText(/Approved by Marco Bellini/)).toBeTruthy();
    expect(
      screen.getByText('It ran as Desk assistant, who asked, approved by Marco Bellini.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    again(
      <ApprovalsView
        {...data}
        tab="decided"
        rows={[{ ...refund, decided: { resolution: 'declined', by: 'Marco Bellini', at } }]}
        onTab={() => {}}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByText('Declined')).toBeTruthy();
    again(
      <ApprovalSheet
        {...sheet}
        row={{ ...refund, decided: { resolution: 'declined', by: 'Marco Bellini', at } }}
      />,
    );
    expect(screen.getByText('It didn’t run.')).toBeTruthy();
  });

  it('scenes: opened, asking first, and in Spanish', () => {
    renderIn(<ApprovalsScene {...data} open="a1" asking />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Approve “Refund a payment”?')).toBeTruthy();
    again(<ApprovalsScene {...data} open="a2" editing={{ text: 'Hi' }} asking />);
    expect(screen.getByText(/It runs with your edits/)).toBeTruthy();
    again(<ApprovalsScene {...data} open="a2" />);
    expect(screen.getByRole('dialog', { name: 'Reply to a report' })).toBeTruthy();
    again(<ApprovalsScene {...data} />, 'es');
    expect(screen.getByText('Aprobaciones')).toBeTruthy();
  });
});

const refundAction: RuleAction = {
  key: 'billing.refund',
  title: 'Refund a payment',
  group: 'Billing',
  risk: 'high',
  alwaysHuman: false,
  rules: [
    { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['support'] },
    { who: ['machines', 'agents'], do: 'run' },
  ],
  defaults: [{ who: ['machines', 'agents'], do: 'approve', edit: true }],
  changed: { by: 'Marco Bellini', at: '2026-10-19T16:05:00.000Z' },
  fields: amount,
};
const rights: RuleAction = {
  ...refundAction,
  key: 'identity.set_rights',
  title: 'Change a person’s rights',
  alwaysHuman: true,
  rules: [],
  defaults: [],
  changed: null,
};
const rulesData: RulesData = { roles, actions: [refundAction, rights] };
const ruleSheet = {
  roles,
  open: null,
  onOpen: () => {},
  onRule: () => {},
  onAdd: () => {},
  onRemove: () => {},
  onDefaults: () => {},
  onSave: () => {},
  onClose: () => {},
};

describe('the rules', () => {
  it('lists each action’s rules in words, and where they come from', () => {
    const onEdit = vi.fn();
    renderIn(<RulesView {...rulesData} onEdit={onEdit} />);
    expect(screen.getByText('For machines and agents: runs at once.')).toBeTruthy();
    expect(screen.getByText('Your own')).toBeTruthy();
    expect(screen.getByText(/No rules: people run it/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit the rules of Refund a payment' }));
    expect(onEdit).toHaveBeenCalledWith(refundAction);
  });

  it('opens an action’s rules: edit one, remove one, add one, back to the defaults', () => {
    const onOpen = vi.fn();
    const onRemove = vi.fn();
    const onDefaults = vi.fn();
    renderIn(
      <RuleSheet
        {...ruleSheet}
        action={refundAction}
        draft={refundAction.rules}
        onOpen={onOpen}
        onRemove={onRemove}
        onDefaults={onDefaults}
      />,
    );
    expect(screen.getByRole('button', { name: 'Save rules' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/waits for Owner, who may edit it first/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit rule 2' }));
    expect(onOpen).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule 1' }));
    expect(onRemove).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the defaults' }));
    expect(onDefaults).toHaveBeenCalled();
    again(<RuleSheet {...ruleSheet} action={rights} draft={[]} open={null} />);
    expect(screen.queryByRole('button', { name: 'Back to the defaults' })).toBeNull();
  });

  it('changes one rule: who, a condition, what it does, approvers and editing', () => {
    const onChange = vi.fn();
    const rule = refundAction.rules[0] as RulesData['actions'][number]['rules'][number];
    renderIn(<RuleForm action={refundAction} roles={roles} rule={rule} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: '150' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, when: [['body.amount', '>', '150']] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove this condition' }));
    expect(onChange).toHaveBeenLastCalledWith({ do: 'approve', approvers: ['support'] });
    fireEvent.click(screen.getByRole('button', { name: 'Add a condition' }));
    expect(onChange.mock.lastCall?.[0].when).toHaveLength(2);
    fireEvent.click(screen.getByRole('switch', { name: 'Support' }));
    expect(onChange).toHaveBeenLastCalledWith({ when: rule.when, do: 'approve' });
    expect(screen.getByRole('switch', { name: 'Owner' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'The approver may edit it first' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, edit: true });
    fireEvent.click(screen.getByRole('radio', { name: /Is refused/ }));
    expect(onChange).toHaveBeenLastCalledWith({ when: rule.when, do: 'refuse' });
    fireEvent.change(screen.getByLabelText('Who it’s about'), { target: { value: 'people' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...rule, who: ['people'] });
  });

  it('never offers “run” to machines on an always-human action', () => {
    const onChange = vi.fn();
    renderIn(
      <RuleForm action={rights} roles={roles} rule={{ do: 'approve' }} onChange={onChange} />,
    );
    expect(screen.queryByRole('radio', { name: /Runs at once/ })).toBeNull();
    expect(screen.getByText('Always a person')).toBeTruthy();
    expect(screen.getByText(/No conditions/)).toBeTruthy();
    again(
      <RuleForm
        action={rights}
        roles={roles}
        rule={{ who: ['people'], do: 'run' }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: /Runs at once/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Who it’s about'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ do: 'approve', edit: false });
  });

  it('scenes: a rule open, and asking first', () => {
    renderIn(
      <RulesScene
        {...rulesData}
        editing={{ action: 'billing.refund', draft: refundAction.rules, open: 0 }}
      />,
    );
    expect(screen.getByText('Rules: Refund a payment')).toBeTruthy();
    expect(screen.getByLabelText('Value')).toBeTruthy();
    again(<RulesScene {...rulesData} editing={{ action: 'billing.refund', draft: [] }} asking />);
    expect(within(screen.getByRole('dialog')).getByText(/No rules/)).toBeTruthy();
  });
});

describe('failed jobs', () => {
  const job = {
    id: 'j1',
    name: 'notifications.send',
    attempts: 5,
    lastError: 'Email provider refused the message\nat send()',
    failedAt: '2026-10-20T07:31:00.000Z',
  };

  it('lists each with its error, tries and the day it is dropped; retry and drop', () => {
    const onRetry = vi.fn();
    const onDrop = vi.fn();
    renderIn(
      <DeadJobsView
        jobs={[job, { ...job, id: 'j2', lastError: null }]}
        onRetry={onRetry}
        onDrop={onDrop}
      />,
    );
    expect(screen.getAllByText('Ran 5 times')).toHaveLength(2);
    expect(screen.getByText('Email provider refused the message')).toBeTruthy();
    expect(screen.getByText('No error was recorded.')).toBeTruthy();
    expect(screen.getAllByText(/Drops on Nov 19, 2026/)).toHaveLength(2);
    expect(screen.getByText(/waits here 30 days/)).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Run notifications.send again' })[0] as HTMLElement,
    );
    expect(onRetry).toHaveBeenCalledWith(job);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Drop notifications.send' })[0] as HTMLElement,
    );
    expect(onDrop).toHaveBeenCalledWith(job);
    expect(dropsOn(job)).toBe('2026-11-19T07:31:00.000Z');
  });

  it('scenes: empty, and asking before a drop or a retry', () => {
    renderIn(<DeadJobsScene jobs={[]} />);
    expect(screen.getByText(/No job has failed/)).toBeTruthy();
    again(<DeadJobsScene jobs={[job]} asking={{ action: 'drop', id: 'j1' }} />);
    expect(within(screen.getByRole('dialog')).getByText(/can’t be undone/)).toBeTruthy();
    again(<DeadJobsScene jobs={[job]} asking={{ action: 'retry', id: 'j1' }} />);
    expect(screen.getByRole('dialog', { name: 'Run notifications.send again?' })).toBeTruthy();
  });
});

describe('the audit log’s requester', () => {
  const base = {
    at: '2026-10-22T11:30:00.000Z',
    actorId: 'k1',
    via: null,
    action: 'billing.refund',
    objectType: null,
    objectId: null,
    screen: null,
    result: 'ok' as const,
    approvedBy: null,
  };

  it('names who asked and who approved on an approved call, and the ID otherwise', () => {
    renderIn(
      <AuditLogScene
        rows={[
          {
            ...base,
            id: 'r1',
            actorKind: 'client',
            approval: { askedBy: 'Bookkeeping sync', approvedBy: 'Marco Bellini' },
          },
          { ...base, id: 'r2', actorKind: 'operator', actorId: 'op-7' },
        ]}
      />,
    );
    expect(screen.getByText('Asked by Bookkeeping sync')).toBeTruthy();
    expect(screen.getByText('Approved by Marco Bellini')).toBeTruthy();
    expect(screen.getByText('op-7')).toBeTruthy();
    expect(screen.queryByText('k1')).toBeNull();
  });
});
