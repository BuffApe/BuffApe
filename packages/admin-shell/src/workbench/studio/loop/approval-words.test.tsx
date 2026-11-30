import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { studioActions } from '../../app/actions.ts';
import { ServedPrototype } from '../../app/ServedPrototype.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { LevelChoices } from '../frame/LevelChoices.tsx';
import { LEVELS } from '../types.ts';
import { BrandPage } from './BrandPage.tsx';
import { BriefPage } from './BriefPage.tsx';
import { PlanPanel } from './FsPlan.tsx';
import { ServedBrand } from './ServedBrand.tsx';

const words = {
  en: {
    auto: 'Autopilot can approve this',
    person: 'You approve',
    prototypeAuto: 'Prototype: Autopilot can approve this',
    prototypePerson: 'Prototype: you approve',
    waitAuto: 'Waits for Autopilot or a person to approve the brand',
    waitPerson: 'Waits for your approval of the brand',
  },
  es: {
    auto: 'Autopilot puede aprobar esto',
    person: 'Tú apruebas',
    prototypeAuto: 'Prototipo: Autopilot puede aprobar esto',
    prototypePerson: 'Prototipo: tú apruebas',
    waitAuto: 'Espera a que Autopilot o una persona apruebe la marca',
    waitPerson: 'Espera tu aprobación de la marca',
  },
};

describe.each(['en', 'es'] as const)('%s: approval words follow the current level', (locale) => {
  const w = words[locale];
  it.each(LEVELS)('names who can approve Brand and Prototype at %s from served facts', (level) => {
    const state = loopFacts();
    // A host's level is read-only. Neither the working file nor a selection supplies the seal.
    state.level = { source: 'host', where: 'Project console' };
    state.committedLevel = level;
    state.effectiveLevel = level;
    if (state.agents.file) state.agents.file.level = level === 'auto' ? 'lead' : 'auto';
    render(
      <LoopLocale locale={locale}>
        <ServedBrand state={state} actions={studioActions(vi.fn())} />
        <ServedPrototype state={state} actions={studioActions(vi.fn())} />
      </LoopLocale>,
    );
    expect(screen.getAllByText(level === 'auto' ? w.auto : w.person)).toHaveLength(2);
  });

  it.each(LEVELS)('names the prototype approver in a full-screen plan at %s', (level) => {
    render(
      <LoopLocale locale={locale}>
        <PlanPanel fs={studioSample.fs} base="C-003 v2" level={level} />
      </LoopLocale>,
    );
    expect(screen.getByText(level === 'auto' ? w.prototypeAuto : w.prototypePerson)).toBeTruthy();
  });

  it.each(LEVELS)('names the brand approval awaited by Journeys at %s', (level) => {
    render(
      <LoopLocale locale={locale}>
        <BrandPage sample={studioSample} level={level} picked={studioSample.brandPick.id} />
      </LoopLocale>,
    );
    expect(screen.getByText(level === 'auto' ? w.waitAuto : w.waitPerson)).toBeTruthy();
  });

  it.each([
    { level: null },
    { level: 'auto', needsRight: 'approve' },
    { level: 'guide', needsRight: 'approve' },
    { level: 'auto', signatures: { required: 1, waiting: ['Founder'], signed: [] } },
  ] as const)('keeps the brand wait neutral without an individual approver: %j', (props) => {
    render(
      <LoopLocale locale={locale}>
        <BrandPage sample={studioSample} picked={studioSample.brandPick.id} {...props} />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        locale === 'en' ? 'Waits for brand approval' : 'Espera la aprobación de la marca',
      ),
    ).toBeTruthy();
  });

  it('keeps the full-screen seal neutral without a level', () => {
    render(
      <LoopLocale locale={locale}>
        <PlanPanel fs={studioSample.fs} base="C-003 v2" />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        locale === 'en'
          ? 'Prototype: approval is recorded here'
          : 'Prototipo: la aprobación se registra aquí',
      ),
    ).toBeTruthy();
  });

  it.each(LEVELS)('money requires a person at %s', (level) => {
    render(
      <LoopLocale locale={locale}>
        <BriefPage sample={studioSample} level={level} />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        locale === 'en' ? 'Money: a person approves' : 'Dinero: una persona aprueba',
      ),
    ).toBeTruthy();
  });

  it('states when a lower choice takes effect while Autopilot is still in effect', () => {
    render(
      <LoopLocale locale={locale}>
        <LevelChoices
          store={{ proposed: 'guide', committed: 'auto', effective: 'auto', status: 'pending' }}
        />
      </LoopLocale>,
    );
    expect(
      screen.getByText(
        locale === 'en'
          ? 'When you choose less autonomy, it takes effect immediately, even if saving fails. The earlier saved level stays in history until the choice is committed.'
          : 'Cuando eliges menos autonomía, se aplica de inmediato, aunque falle el guardado. El nivel anterior permanece en el historial hasta registrar la elección.',
      ),
    ).toBeTruthy();
  });
});
