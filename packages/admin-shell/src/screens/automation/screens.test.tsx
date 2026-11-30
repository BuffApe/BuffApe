// Rules (E5) and Playbooks wired to their routes, answers checked against the routes' schemas:
// rules in words (never an operator's ID), a change asked first and sent only on a yes, and a
// playbook's Markdown shown as text.
import { listPlaybooks, readPlaybook } from '@buffcore/contracts/automation';
import { listRules, type RuleRow, setRules } from '@buffcore/contracts/rules';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAdmin } from '../../admin.tsx';
import { fakeFetch, type Handlers, owner, product } from '../../test/helpers.tsx';
import { operators } from '../../test/inbox.tsx';
import { answer, key } from '../../test/queue.tsx';

const AT = '2026-10-13T14:30:00.000Z';
const GONE = '01928c6e-0000-7000-8000-0000000000ff';

const refund: RuleRow = {
  action: 'billing.refund',
  title: 'Refund a payment',
  risk: 'high',
  alwaysHuman: false,
  rules: [{ when: [['body.amount', '>', 100]], do: 'approve' }],
  defaults: [{ who: ['machines', 'agents'], do: 'approve', edit: true }],
  changedAt: AT,
  changedBy: GONE,
  fields: [{ key: 'body.amount', type: 'number' }],
};
const rights: RuleRow = {
  ...refund,
  action: 'identity.set_rights',
  title: 'Change a person’s rights',
  alwaysHuman: true,
  rules: [{ who: ['machines', 'agents'], do: 'refuse' }],
  defaults: [{ who: ['machines', 'agents'], do: 'refuse' }],
  changedAt: null,
  changedBy: null,
  fields: [],
};

function start(handlers: Handlers, path: string) {
  window.history.replaceState(null, '', path);
  const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }), ...operators, ...handlers });
  const features = ['ai', 'automation'];
  const Admin = createAdmin({
    apiUrl: 'http://api.test',
    product: { ...product, features },
    fetch: api.fetch,
  });
  render(<Admin />);
  return api;
}

describe('Automation › Rules', () => {
  it('says each action’s rules in words, and a former operator never as an ID', async () => {
    start(
      { [key(listRules)]: () => answer(listRules, { items: [refund, rights] }) },
      '/automation/rules',
    );
    expect(
      await screen.findByText(
        'For anyone, when amount is more than 100: waits for Owner to approve it.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('For machines and agents: is refused.')).toBeTruthy();
    expect(screen.queryByText(new RegExp(GONE))).toBeNull();
  });

  it('asks first, saying the rules in order; sends them only on a yes', async () => {
    const api = start(
      {
        [key(listRules)]: () => answer(listRules, { items: [refund] }),
        [key(setRules, { action: refund.action })]: (body) =>
          answer(setRules, { ...refund, rules: (body as { rules: RuleRow['rules'] }).rules }),
      },
      '/automation/rules',
    );
    const sent = () => api.calls.filter((c) => c.key === key(setRules, { action: refund.action }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Edit the rules of Refund a payment' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove rule 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
    const ask = screen.getByRole('dialog', { name: 'Change the rules of “Refund a payment”?' });
    expect(within(ask).getByText(/No rules: people run it/)).toBeTruthy();
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(sent()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: /Change the rules/ })).getByRole('button', {
        name: 'Save rules',
      }),
    );
    await waitFor(() => expect(sent().map((c) => c.body)).toEqual([{ rules: [] }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('goes back to the package’s defaults, asked first', async () => {
    const api = start(
      {
        [key(listRules)]: () => answer(listRules, { items: [refund] }),
        [key(setRules, { action: refund.action })]: () =>
          answer(setRules, { ...refund, rules: refund.defaults, changedAt: null, changedBy: null }),
      },
      '/automation/rules',
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Edit the rules of Refund a payment' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back to the defaults' }));
    const ask = screen.getByRole('dialog', { name: /Change the rules/ });
    expect(within(ask).getByText(/Rule 1: For machines and agents/)).toBeTruthy();
    fireEvent.click(within(ask).getByRole('button', { name: 'Back to the defaults' }));
    await waitFor(() =>
      expect(
        api.calls
          .filter((c) => c.key === key(setRules, { action: refund.action }))
          .map((c) => c.body),
      ).toEqual([{ rules: null }]),
    );
  });

  it('says so when the rules can’t be read', async () => {
    start(
      {
        [key(listRules)]: () => ({
          status: 500,
          body: { code: 'internal', messageKey: 'core.errors.internal' },
        }),
      },
      '/automation/rules',
    );
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('Automation › Playbooks', () => {
  const support = {
    area: 'support',
    title: 'Support',
    body: '# Support\n\n- Reply in **their** language.\n\n<img src=x onerror="alert(1)"> <script>alert(2)</script>',
  };

  it('lists the playbooks and reads one, its Markdown as text and never as HTML', async () => {
    start(
      {
        [key(listPlaybooks)]: () =>
          answer(listPlaybooks, { items: [{ area: 'support', title: 'Support' }] }),
        [key(readPlaybook, { area: 'support' })]: () => answer(readPlaybook, support),
      },
      '/automation/playbooks',
    );
    const list = await screen.findByRole('table', { name: 'Playbooks' });
    fireEvent.click(await within(list).findByText('Support'));
    expect(await screen.findByText('MCP clients get it as the prompt support.')).toBeTruthy();
    expect(window.location.search).toBe('?playbook=support');
    expect(screen.getByText('their').tagName).toBe('STRONG');
    expect(screen.getByText(/<script>alert\(2\)<\/script>/)).toBeTruthy();
    expect(document.querySelector('img, script')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All playbooks' }));
    expect(await screen.findByRole('table', { name: 'Playbooks' })).toBeTruthy();
  });

  it('says how to add one when the product has none', async () => {
    start(
      { [key(listPlaybooks)]: () => answer(listPlaybooks, { items: [] }) },
      '/automation/playbooks',
    );
    expect(
      await screen.findByText(/Add Markdown files to the product's playbooks folder/),
    ).toBeTruthy();
  });
});
