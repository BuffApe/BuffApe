import type { en } from './intl-locales.en.ts';

export const es: typeof en = {
  'intlLocales.generate': 'Genera los cargadores de datos de Intl para la aplicación nativa',
  'intlLocales.noData': 'El idioma {locale} no tiene datos de Intl en {pkg}.',
  'intlLocales.missingPackage': 'Falta {pkg} en la aplicación. Instala primero sus dependencias.',
  'intlLocales.stale': 'Falta {file} o está desactualizado. Ejecuta pnpm ape i18n generate.',
  'intlLocales.unwired':
    'Ninguna pantalla de {dir} importa {file} todavía: pasa sus exportaciones como catálogos (como en shell.ts y main.tsx de un producto nuevo), o sus idiomas no se mostrarán.',
  'intlLocales.wrote': 'Se escribió {file}.',
  'intlLocales.webOnly':
    'Sin plataforma de teléfono: se escribió {file} sin datos de Intl (la web ya los tiene) y no hacen falta paquetes.',
  'intlLocales.noPlatforms':
    'buffcore.config.ts no lista plataformas: se trata como nativo (se genera y se comprueba el archivo).',
};
