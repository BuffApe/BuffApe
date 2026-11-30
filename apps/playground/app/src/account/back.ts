import { router } from 'expo-router';

/** Back where the person came from, else to `fallback` (a screen opened from a link has no history). */
export const backTo = (fallback: '/' | '/account') => () =>
  router.canGoBack() ? router.back() : router.replace(fallback);
