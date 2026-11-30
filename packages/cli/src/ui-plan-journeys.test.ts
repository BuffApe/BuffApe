import { expect, it } from 'vitest';
import { parseJourneys } from './commands/ui/plan-journeys.ts';

it('reads escaped pipes inside a journey cell and keeps later columns aligned', () => {
  const journeys = parseJourneys(String.raw`
| Journey | Actor | Surface | Steps |
| --- | --- | --- | --- |
| Checkout \| renew | Customer | web | Pick a plan \| renew a plan → Pay |
| Checkout \| renew | Customer | web | Check the receipt |
`);
  expect(journeys).toMatchObject([
    {
      role: 'Customer',
      where: 'web',
      names: ['Checkout | renew'],
      steps: { 'Checkout | renew': ['Pick a plan | renew a plan', 'Pay', 'Check the receipt'] },
    },
  ]);
});
