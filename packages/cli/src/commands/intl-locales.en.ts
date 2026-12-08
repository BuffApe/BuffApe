export const en = {
  'intlLocales.generate': "Generate the app's native Intl locale loaders",
  'intlLocales.noData': 'Locale {locale} has no Intl locale data in {pkg}.',
  'intlLocales.missingPackage': '{pkg} is missing from the app. Install its dependencies first.',
  'intlLocales.stale': '{file} is missing or stale. Run pnpm ape i18n generate.',
  'intlLocales.wrote': 'Wrote {file}.',
  'intlLocales.unwired':
    "No screen in {dir} imports {file} yet: pass its exports as the catalogs (as in a new product's shell.ts and main.tsx), or its languages won't show.",
  'intlLocales.webOnly':
    'No phone platform: wrote {file} with no Intl data (the web has it already); no packages needed.',
  'intlLocales.noPlatforms':
    'buffcore.config.ts lists no platforms: treated as native (the file is generated and checked).',
};
