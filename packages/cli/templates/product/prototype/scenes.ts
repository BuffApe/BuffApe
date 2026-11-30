// {{name}}'s prototype: its screens as scenes (a view with synthetic sample props), the flow
// through them, and the design system's showcase. See them at
// http://127.0.0.1:{{block}}01/prototype while `pnpm dev` runs, and play the prototype's app at the
// app's /prototype. Follow the ape-prototype skill to change them and get a commit of them approved.
import { defineScenes } from '@buffcore/config';
import type * as admin from '../apps/admin/src/prototype/views.ts';
import type * as app from '../apps/app/src/prototype/views.ts';
import product from '../buffcore.config.ts';
import { showcase } from '../design/showcase.ts';
import { theme } from '../design/theme.ts';
import { member } from './data/member.ts';
import { seed } from './seeds.ts';
import { currentPerson } from './store.ts';
import { activityData, languages } from './view-data.ts';

/** Taps do nothing in a scene; the prototype's app (`prototype/home.tsx`) is where they act. */
const tap = () => {};
const signIn = seed('signed-out').signIn;

export default defineScenes<{ app: typeof app; admin: typeof admin }>({
  theme,
  scenes: [
    {
      key: 'sign-in',
      title: 'Sign in',
      surface: 'app',
      view: 'SignInView',
      props: {
        step: signIn.step,
        email: member.email,
        password: signIn.password,
        code: '',
        onEmail: tap,
        onPassword: tap,
        onCode: tap,
        onSubmit: tap,
        onResend: tap,
        onBack: tap,
      },
    },
    {
      key: 'home',
      title: 'Home',
      surface: 'app',
      view: 'HomeView',
      props: { name: currentPerson(seed('home'))?.name ?? '', onSettings: tap },
    },
    {
      key: 'settings',
      title: 'Settings',
      surface: 'app',
      view: 'SettingsView',
      props: {
        languages: languages(product.locales),
        locale: 'en',
        onLocale: tap,
        mode: 'light',
        onMode: tap,
        email: currentPerson(seed('settings'))?.email ?? '',
        onSignOut: tap,
        onBack: tap,
      },
    },
    {
      key: 'activity',
      title: 'Activity',
      surface: 'app',
      view: 'ActivityView',
      props: { ...activityData(seed('activity')), onSend: tap, onCredit: tap, onBack: tap },
    },
    ...showcase,
  ],
  flows: [
    {
      key: 'first-run',
      title: 'First run',
      steps: [
        { scene: 'sign-in', caption: 'The sign-in screen: your email and password.' },
        { scene: 'home', caption: 'Home greets you by name.' },
        { scene: 'settings', caption: 'Settings holds the language and display.' },
      ],
    },
  ],
});
