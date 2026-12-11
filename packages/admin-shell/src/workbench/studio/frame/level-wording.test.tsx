import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { LevelChoiceContext } from '../../app/level-choice.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { LEVELS } from '../types.ts';
import { LevelChoices } from './LevelChoices.tsx';
import { LoopSteps } from './LoopSteps.tsx';

// The server needs approve:release, approve:brand, approve:prototype or named people, not the
// viewer, and the rail does not know the viewer's rights: it says "a person". The level sheet makes
// no approval claim of its own: who approves Brand and Prototype is on those pages.
const words = {
  en: { step: 'A person approves this step', seal: 'A person approves', you: /\bYou approve\b/ },
  es: {
    step: 'Una persona aprueba este paso',
    seal: 'Una persona aprueba',
    you: /\bTú apruebas\b|lo apruebas tú/,
  },
} as const;

describe.each(['en', 'es'] as const)('%s: FU36 round 4, role approvals are not "you"', (locale) => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const w = words[locale];

  it.each([...LEVELS, undefined])('the rail at %s names "a person", beside the sheet', (level) => {
    const store = level && {
      proposed: level,
      committed: level,
      effective: level,
      status: 'saved' as const,
    };
    const { container } = render(
      <I18nProvider translator={translator}>
        <LevelChoiceContext value={store ?? { proposed: 'auto', status: 'unknown' }}>
          <LevelChoices store={store ?? { proposed: 'auto', status: 'unknown' }} />
          <LoopSteps stage="brief" level={level} page="brief" collapsed={false} onGo={() => {}} />
        </LevelChoiceContext>
      </I18nProvider>,
    );
    // Release is a person at every level, and when the level is unknown.
    expect(screen.getAllByRole('img', { name: w.step }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryAllByRole('img', { name: w.you })).toHaveLength(0);
    if (level && level !== 'auto') {
      expect(screen.queryAllByText(w.seal)).toHaveLength(0);
      expect(screen.getAllByRole('img', { name: w.step })).toHaveLength(3);
    }
    expect(container.textContent).not.toMatch(w.you);
  });
});
