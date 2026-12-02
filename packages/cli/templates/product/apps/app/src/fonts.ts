import type { Fonts } from '@buffcore/app-shell';

// Bundled starter fonts (Fontsource, OFL). Use the theme's family names as keys. A family from
// the design system takes one line here, by hand: 'Family Name':
// require('../../../design/fonts/<file>.ttf'). Use a TTF or OTF file: phones load only those
// (a WOFF2 file is for the console and the web). The milestone scan refuses require.context, so
// the app cannot list design/fonts/ by itself.
export const fonts: Fonts = {
  'Public Sans': require('../assets/fonts/PublicSans.ttf'),
  Nunito: require('../assets/fonts/Nunito.ttf'),
  'IBM Plex Mono': require('../assets/fonts/IBMPlexMono.ttf'),
};
