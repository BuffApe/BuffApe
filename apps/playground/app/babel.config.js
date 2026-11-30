/**
 * Expo's preset, plus Unistyles' plugin: it lets styles follow the theme without re-rendering.
 * Unminified web exports need the Unistyles wrappers in installed and linked components.
 */
module.exports = (api) => {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      [
        'react-native-unistyles/plugin',
        { root: 'src', autoProcessPaths: ['@buffcore/', 'packages/ui/', 'packages/app-shell/'] },
      ],
    ],
  };
};
