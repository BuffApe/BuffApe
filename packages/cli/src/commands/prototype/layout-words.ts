import { createI18n } from '@buffcore/i18n';
import { en } from './layout.en.ts';
import { locale } from './messages.ts';

const es: typeof en = {
  'layout.overlap':
    'Sugerencia de maquetación: escena "{scene}": {element} se superpone a {other} en {width} x {height} px, y ninguno es una capa (un menú, una hoja, un aviso).',
  'layout.edge':
    'Sugerencia de maquetación: escena "{scene}": {element} queda {offset} px fuera del borde que comparten {count} de sus hermanos.',
  'layout.padding':
    'Sugerencia de maquetación: escena "{scene}": {element} tiene un relleno de {own} px donde {count} hermanos del mismo tipo tienen {usual} px (arriba, final, abajo, inicio / huecos entre filas y columnas).',
  'layout.gap':
    'Sugerencia de maquetación: escena "{scene}": los {gap} px entre {other} y {element} no son un paso de la escala de espaciado; el más cercano es {token} ({value} px).',
};

const translator = createI18n({ catalogs: [{ en, es }] });

export const layoutText = (key: keyof typeof en, values?: Record<string, unknown>) =>
  translator.t(locale(), key, values);
