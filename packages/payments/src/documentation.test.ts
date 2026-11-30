// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { changeItems, paidLineOf, paidLinesOf, paymentsSettings } from './server.ts';

it('documents the exported paid-line API and its event and configuration contracts', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const helper of [paidLineOf, paidLinesOf]) expect(readme).toContain(`${helper.name}(em,`);
  expect(paymentsSettings.shape).toHaveProperty('lineTypes');
  for (const name of ['payments.line_paid', 'payments.line_refunded', 'payments.lineTypes'])
    expect(readme).toContain(`\`${name}\``);
});

it('documents subscription items, their action, settings, event and additive upgrade', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  expect(readme).toContain(`${changeItems.name}(ctx, accountId, items)`);
  for (const text of [
    'quantity: true',
    'addOn: true',
    'payments.change_items',
    'payments.item_changed',
    '{ plan, from, to }',
    'items: [{ plan, quantity }]',
  ])
    expect(readme).toContain(text);
  const plan = paymentsSettings.shape.plans.parse({
    test: { name: 'test', quantity: true, addOn: true },
  });
  expect(plan.test).toMatchObject({ quantity: true, addOn: true });
  const section =
    readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8')
      .split(/\r?\n## /)
      .find((part) => /^- .*BR54/m.test(part)) ?? '';
  for (const text of [
    '0003-subscription-items',
    '`items`',
    '{ items }',
    'typed `Billing` or `Subscription`',
    '[{ plan, quantity: 1 }]',
  ])
    expect(section).toContain(text);
  expect(section).toContain('**Upgrade notes** (`payments`):');
});

it('documents the composition hook and one end-state changelog entry with separate upgrade notes', () => {
  const modules = readFileSync(new URL('../../../docs/MODULES.md', import.meta.url), 'utf8');
  const field = modules.split(/\r?\n/).find((line) => line.startsWith('| `eventsFromSettings`'));
  expect(field).toContain('validated settings');
  expect(field).toContain('once at composition');
  // The section that holds AFF0's entry: Unreleased until a release cut moves it under its version.
  const section =
    readFileSync(new URL('../../../CHANGELOG.md', import.meta.url), 'utf8')
      .split(/\r?\n## /)
      .find((part) => /^- .*AFF0/m.test(part)) ?? '';
  expect(section.match(/^- .*AFF0/gm)).toHaveLength(1);
  expect(section).toContain('additive server API `ModuleManifest.eventsFromSettings`');
  expect(section).not.toContain('0003-line-tax');
  expect(section.trimEnd().split(/\r?\n/).at(-1)).toMatch(/^\*\*Upgrade notes\*\* \(`payments`\):/);
});
