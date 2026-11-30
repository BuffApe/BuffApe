import type { AssistantPlan } from '@buffcore/contracts/automation';
import { createI18n } from '@buffcore/i18n';
import { cleanup, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { renderIn } from '../../test/helpers.tsx';
import { Audit } from './Audit.tsx';
import { auditText, mapPlan } from './map-plan.ts';

const at = '2026-11-04T12:00:00.000Z';
const plan: AssistantPlan = {
  title: 'Plan',
  stage: 'done',
  approvalId: 'AP-1',
  approval: null,
  aiMicro: 0,
  steps: [
    {
      id: 's1',
      actionKey: 'messages.send',
      input: {},
      summary: 'Email the weekly orderers',
      when: { kind: 'now' },
      state: 'done',
      reason: null,
      alwaysHuman: false,
      recipients: [],
      sendMicro: 0,
      ranAt: at,
    },
  ],
};

it.each(['en', 'es'])(
  'uses whole audit sentences for the asker and a named operator: %s',
  (locale) => {
    const t = createI18n({ catalogs: [adminCatalog], locale }).forLocale(locale);
    const mapped = mapPlan(plan, t);
    const self = renderIn(<Audit lines={mapped.audit} />, locale);
    expect(
      screen.getByText(locale === 'es' ? /de tu plan se ejecutó/ : /of your plan ran/),
    ).toBeTruthy();
    expect(self.container.textContent).toContain('Email the weekly orderers');
    expect(self.container.textContent).not.toMatch(/messages\.send|operator you|operador tú/);
    cleanup();
    const text = auditText(
      t,
      { action: 'Email the weekly orderers', actionKey: 'messages.send', state: 'done' },
      'AP-1',
      'Marco',
    );
    renderIn(<Audit lines={[{ at, stepId: 's1', text }]} />, locale);
    expect(
      screen.getByText(
        locale === 'es' ? /del plan de Marco se ejecutó/ : /of the plan for Marco ran/,
      ),
    ).toBeTruthy();
    expect(text).toContain('Email the weekly orderers');
  },
);

it('uses the action key only when the step has no words for its action', () => {
  const t = createI18n({ catalogs: [adminCatalog], locale: 'en' }).forLocale('en');
  const missingWords = { ...plan, steps: plan.steps.map((s) => ({ ...s, summary: '  ' })) };
  expect(mapPlan(missingWords, t).audit[0]?.text).toContain('messages.send');
});

it.each([
  ['en', 'did not run'],
  ['es', 'no se ejecutó'],
])('says a step that did not run in words, never a state label: %s', (locale, words) => {
  const t = createI18n({ catalogs: [adminCatalog], locale }).forLocale(locale);
  const text = auditText(
    t,
    { action: 'Email the weekly orderers', actionKey: 'messages.send', state: 'not-run' },
    'AP-1',
  );
  expect(text).toContain(words);
  expect(text).not.toMatch(/Did not run|No se ejecutó|as w/);
});
