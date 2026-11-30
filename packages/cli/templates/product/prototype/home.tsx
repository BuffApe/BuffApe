/**
 * {{name}}'s prototype as one app: the real Home, Settings and sign-in screens over the store in
 * `store.ts`, with the states and journeys panel outside them (PROTOTYPE.md, PROCESS.md stage 4).
 * Development only: `apps/app/src/app/prototype.tsx` loads this file behind __DEV__.
 */
import {
  type PrototypeControls,
  PrototypeHomeRoute,
  type PrototypeLook,
  SettingsView,
  SignInView,
} from '@buffcore/app-shell/prototype';
import { useT } from '@buffcore/i18n/react';
import activityEn from '../apps/app/src/i18n/activity.en.ts';
import activityEs from '../apps/app/src/i18n/activity.es.json' with { type: 'json' };
import en from '../apps/app/src/i18n/en.ts';
import es from '../apps/app/src/i18n/es.json' with { type: 'json' };
import { ActivityView } from '../apps/app/src/prototype/ActivityView.tsx';
import { HomeView } from '../apps/app/src/screens/HomeView.tsx';
import product from '../buffcore.config.ts';
import { journeys } from './journeys.ts';
import { START, seed, states } from './seeds.ts';
import { type Action, currentPerson, type Page, reduce } from './store.ts';
import { activityData, languages } from './view-data.ts';

/** The app's strings, for its screens and the panel. */
const CATALOGS = [
  { en, es },
  { en: activityEn, es: activityEs },
];
const options = languages(product.locales);

/** A control the password step doesn't show. */
const nothing = () => {};

/** The app's screen for a page: the panel sets the look, and every button dispatches an action. */
function Screens({
  page,
  controls,
  dispatch,
}: {
  page: Page;
  controls: PrototypeControls;
  dispatch: (action: Action) => void;
}) {
  const t = useT();
  switch (page.screen) {
    case 'activity':
      return (
        <ActivityView
          {...activityData(page)}
          onSend={() => dispatch({ type: 'send-messages' })}
          onCredit={() => dispatch({ type: 'record-credit' })}
          onBack={() => dispatch({ type: 'go', screen: 'home' })}
        />
      );
    case 'home':
      return (
        <HomeView
          name={currentPerson(page)?.name ?? ''}
          onSettings={() => dispatch({ type: 'go', screen: 'settings' })}
        />
      );
    case 'settings':
      return (
        <SettingsView
          languages={options}
          locale={controls.look.locale}
          onLocale={(locale) => controls.setLook({ locale })}
          mode={controls.look.mode}
          onMode={(mode) => controls.setLook({ mode })}
          email={currentPerson(page)?.email ?? ''}
          onSignOut={() => dispatch({ type: 'signed-out' })}
          onBack={() => dispatch({ type: 'go', screen: 'home' })}
        />
      );
    case 'sign-in':
      return (
        <SignInView
          step={page.signIn.step}
          email={page.signIn.email}
          password={page.signIn.password}
          code=""
          onEmail={(email) => dispatch({ type: 'email', email })}
          onPassword={(password) => dispatch({ type: 'password', password })}
          onCode={nothing}
          onSubmit={() => dispatch({ type: 'sign-in-started' })}
          onResend={nothing}
          onBack={nothing}
          error={page.signIn.error ? t('prototype.signIn.wrongPassword') : undefined}
        />
      );
  }
}

/** The prototype's entry: the app, its look from the URL, and its states and journeys panel. */
export function PrototypeApp({
  look,
  embedded,
}: {
  look?: Partial<PrototypeLook>;
  embedded?: boolean;
}) {
  return (
    <PrototypeHomeRoute
      product={product.name}
      locales={product.locales}
      catalogs={CATALOGS}
      states={states}
      journeys={journeys}
      start={START}
      seed={seed}
      reduce={reduce}
      render={(page, controls, dispatch) => (
        <Screens page={page} controls={controls} dispatch={dispatch} />
      )}
      look={look}
      embedded={embedded}
    />
  );
}
