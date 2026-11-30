import { useT } from '@buffcore/i18n/react';
import { themes } from '@buffcore/tokens';
import { createRoot } from 'react-dom/client';
import { PlaygroundHome } from '../../../../../../apps/playground/prototype/home.tsx';
import { PrototypeHomeRoute } from '../../../../../app-shell/src/prototype/home.tsx';
import type { PrototypeJourney } from '../../../../../app-shell/src/prototype/home-types.ts';
import { configureThemes } from '../../../../../app-shell/src/themes.ts';
import activityEn from '../../../../../cli/templates/product/apps/app/src/i18n/activity.en.ts';
import activityEs from '../../../../../cli/templates/product/apps/app/src/i18n/activity.es.json' with {
  type: 'json',
};
import en from '../../../../../cli/templates/product/apps/app/src/i18n/en.ts';
import es from '../../../../../cli/templates/product/apps/app/src/i18n/es.json' with {
  type: 'json',
};
import type { State } from '../../../../../cli/templates/product/prototype/seeds.ts';
import { seed, states } from '../../../../../cli/templates/product/prototype/seeds.ts';
import type {
  Action,
  Screen as ScreenName,
} from '../../../../../cli/templates/product/prototype/store.ts';
import {
  currentPerson,
  type Page,
  reduce,
} from '../../../../../cli/templates/product/prototype/store.ts';

configureThemes(themes.neutral, { dev: true });
const query = new URLSearchParams(location.search);
const catalogs = [
  { en, es },
  { en: activityEn, es: activityEs },
];
declare global {
  interface Window {
    pr1Journeys: readonly PrototypeJourney<State, ScreenName, Action>[];
  }
}
const journeys = window.pr1Journeys;
function Screen({ page }: { page: Page }) {
  const t = useT();
  return (
    <div data-real-screen={page.screen} style={{ padding: 16 }}>
      <p>
        {page.screen === 'home'
          ? t('app.home.hello', { name: currentPerson(page)?.name ?? '' })
          : page.screen}
      </p>
      {page.signIn.error && <p data-error>{page.signIn.error}</p>}
    </div>
  );
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing app fixture root');
createRoot(root).render(
  query.has('notes') ? (
    <PlaygroundHome
      embedded={query.get('embed') === '1'}
      look={{ locale: query.get('locale') ?? 'en', mode: query.get('mode') ?? 'light' }}
    />
  ) : (
    <PrototypeHomeRoute
      product="Example"
      locales={['en', 'es']}
      catalogs={catalogs}
      states={states}
      journeys={query.has('empty') ? [] : journeys}
      start="home"
      seed={seed}
      reduce={reduce}
      look={{ locale: query.get('locale') ?? 'en', mode: query.get('mode') ?? 'light' }}
      embedded={query.get('embed') === '1'}
      render={(page) => <Screen page={page} />}
    />
  ),
);
