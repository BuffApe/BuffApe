// The app's prototype scene page at /_scene. Development only: `app/_scene.tsx` loads this file
// behind __DEV__, so production builds leave it, the scenes and the sample data out.
import { createScene } from '@buffcore/app-shell/prototype';
import { useLocalSearchParams } from 'expo-router';
import scenes from '../../../../prototype/scenes.ts';
import { extensions } from '../extensions.gen.ts';
import activityEn from '../i18n/activity.en.ts';
import activityEs from '../i18n/activity.es.json' with { type: 'json' };
import en from '../i18n/en.ts';
import es from '../i18n/es.json' with { type: 'json' };
import * as views from './views.ts';

const Scene = createScene({
  scenes,
  views,
  catalogs: [
    { en, es },
    { en: activityEn, es: activityEs },
  ],
  extensions,
});

type Query = { key?: string; theme?: string; mode?: string; locale?: string; scale?: string };

export function SceneRoute() {
  const { key, theme, mode, locale, scale } = useLocalSearchParams<Query>();
  return <Scene scene={key} theme={theme} mode={mode} locale={locale} scale={scale} />;
}
