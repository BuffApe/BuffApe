import type { en } from './i18n-add.en.ts';

export const es: typeof en = {
  'i18nAdd.describe':
    'Ofrece un idioma más: lo añade a locales, escribe sus archivos de catálogo, prepara sus textos y comprueba',
  'i18nAdd.english': 'El inglés siempre se ofrece. Indica otro idioma, como es.',
  'i18nAdd.invalid': '{code} no es un código de idioma. Usa uno como es, fr o pt-BR.',
  'i18nAdd.already': '{code} ya se ofrece.',
  'i18nAdd.noLocales': 'buffcore.config.ts no tiene una lista locales a la que añadir {code}.',
  'i18nAdd.added': 'Se añadió {code} a locales en buffcore.config.ts.',
  'i18nAdd.write':
    'Sus textos se leen en inglés hasta que se traduzcan: escríbelos en los archivos {code} de la lista, o activa generation y ejecuta ape i18n translate {code}.',
};
