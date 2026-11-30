// A real React page bundled in memory by the keyboard test; no development server is needed.
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { createRoot } from 'react-dom/client';
import en from '../../i18n/en.ts';
import es from '../../i18n/es.json' with { type: 'json' };
import { DisclosureScene } from '../DisclosureScene.tsx';
import { disclosureScenes } from '../disclosure-scenes.ts';

const scene = disclosureScenes.find((entry) => entry.key === 'disclosure-focus');
if (!scene) throw new Error('Missing disclosure focus fixture');
createRoot(document.getElementById('root') as HTMLElement).render(
  <I18nProvider translator={createI18n({ catalogs: [{ en, es }], locale: 'en' })}>
    <DisclosureScene {...scene.props} />
  </I18nProvider>,
);
