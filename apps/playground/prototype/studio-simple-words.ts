import { createI18n } from '@buffcore/i18n';
import { useLocale } from '@buffcore/i18n/react';

const en = {
  'simple.settings': 'Settings',
  'simple.level.chip': 'Development level: {level}',
  'simple.dev.branch': 'Branch',
};
const es = {
  'simple.settings': 'Ajustes',
  'simple.level.chip': 'Nivel de desarrollo: {level}',
  'simple.dev.branch': 'Rama',
};

/** The scene frame's own words. */
const words = createI18n({ catalogs: [{ en, es }], pseudo: true });

export function useSimpleT() {
  const { locale } = useLocale();
  return (key: keyof typeof en, values?: Record<string, string | number>) =>
    words.t(locale, key, values);
}
