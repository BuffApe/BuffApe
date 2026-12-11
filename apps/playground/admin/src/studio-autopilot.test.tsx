import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { studioCatalog } from '../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import { AutoChoiceScene } from './prototype/AutoChoiceScene.tsx';
import { autoScenes } from './prototype/auto-scenes.ts';

it.each(autoScenes)('$key is driven by saved choice props in both languages', (scene) => {
  for (const locale of ['en', 'es']) {
    const html = renderToStaticMarkup(
      <I18nProvider translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale })}>
        <AutoChoiceScene {...scene.props} />
      </I18nProvider>,
    );
    expect(html).toContain(
      locale === 'en' ? 'Chosen by Codex for you' : 'Elegido por Codex para ti',
    );
    if (scene.key.endsWith('merge')) expect(html).toContain('git revert -m 1');
    else expect(html).toContain(locale === 'en' ? 'Change' : 'Cambiar');
  }
});
