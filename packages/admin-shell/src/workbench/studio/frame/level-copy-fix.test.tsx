import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { type LevelChoice, LevelChoiceContext } from '../../app/level-choice.tsx';
import frameEs from '../i18n/frame.es.json' with { type: 'json' };
import { studioCatalog } from '../i18n/index.ts';
import levelsEs from '../i18n/levels.es.json' with { type: 'json' };
import loopEs from '../i18n/loop.es.json' with { type: 'json' };
import { LevelChoices } from './LevelChoices.tsx';
import { LoopSteps } from './LoopSteps.tsx';
import { StudioRail } from './StudioRail.tsx';

const personOnly = {
  en: 'Development: release, deployment, money, production actions and named-person approvals. Business automation: child safety, consent, privacy-request sign-off, deleting data, refunds above the playbook limit, security and access changes, publishing content sets, and publishing or rolling back an AI purpose’s profile.',
  es: 'Desarrollo: lanzamiento, despliegue, dinero, acciones en producción y aprobaciones de personas concretas. Automatización del negocio: seguridad infantil, consentimiento, aprobación de solicitudes de privacidad, eliminación de datos, reembolsos por encima del límite del manual, cambios de seguridad y acceso, publicación de conjuntos de contenido y publicación o reversión del perfil de un propósito de IA.',
};

describe.each(['en', 'es'] as const)('%s: FU36 honest descriptions', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const t = (key: string) => translator.t(locale, key);
  const saved: LevelChoice = {
    proposed: 'auto',
    committed: 'auto',
    effective: 'auto',
    status: 'saved',
  };

  it('MUST4: the rail legend is one line and never names Brand or Prototype as person-only', () => {
    render(
      <I18nProvider translator={translator}>
        <StudioRail
          level="auto"
          product={{ name: 'Fixture', branch: 'main', agent: { name: 'Codex', line: '' } }}
          rail={{ form: 'loop', stage: 'prototype' }}
          page="prototype"
          collapsed={false}
          onGo={() => {}}
        />
      </I18nProvider>,
    );
    const legend = screen.getByText(t('studio.frame.seal.key'));
    expect(legend.textContent).toBe(
      locale === 'en' ? 'Steps a person approves' : 'Pasos que aprueba una persona',
    );
    expect(legend.textContent).not.toMatch(/brand|prototype|marca|prototipo/i);
    // The long list left the rail: nothing in it claims to be the full list any more.
    expect(screen.queryByText(personOnly[locale])).toBeNull();
  });

  it.each([
    { proposed: 'auto', status: 'unknown' },
    { proposed: 'guide', committed: 'auto', effective: 'guide', status: 'refused' },
  ] satisfies LevelChoice[])(
    'MUST5: completed Brand does not claim a human signer after reload/downgrade: %j',
    (choice) => {
      render(
        <I18nProvider translator={translator}>
          <LevelChoiceContext value={choice}>
            <LoopSteps
              stage="prototype"
              level="auto"
              page="prototype"
              collapsed={false}
              onGo={() => {}}
            />
          </LevelChoiceContext>
        </I18nProvider>,
      );
      const brand = screen.getByRole('button', {
        name: new RegExp(`^${t('studio.frame.page.brand')}`),
      });
      expect(
        within(brand).getByRole('img', { name: locale === 'en' ? 'Approved' : 'Aprobado' }),
      ).toBeTruthy();
      expect(
        within(brand).queryByRole('img', { name: /Approved by you|Aprobado por ti/i }),
      ).toBeNull();
    },
  );

  it('MUST6: Details explain that saving commits every change in plan/agents.md', () => {
    render(
      <I18nProvider translator={translator}>
        <LevelChoices store={saved} onLevel={() => {}} />
      </I18nProvider>,
    );
    // The surface says only "Saved"; Details say where the level is kept and what a save takes.
    const details = screen.getByRole('button', { name: t('studio.level.details') });
    expect(details.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(details);
    expect(
      screen.getByText(
        locale === 'en'
          ? 'Your level is kept in plan/agents.md, with your product’s code.'
          : 'Tu nivel se guarda en plan/agents.md, junto al código de tu producto.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        locale === 'en'
          ? 'Saving it saves that file, with any other change you made in it.'
          : 'Guardarlo guarda ese archivo, con cualquier otro cambio que hayas hecho en él.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(t('studio.level.status.saved'));
  });
});

it.each([
  ['frame.es.json', frameEs],
  ['levels.es.json', levelsEs],
  ['loop.es.json', loopEs],
])('Spanish catalog %s preserves real UTF-8 letters', (_name, catalog) => {
  for (const [key, value] of Object.entries(catalog)) {
    expect(value, key).not.toMatch(/\p{L}\?\p{L}|\uFFFD/u);
  }
});
