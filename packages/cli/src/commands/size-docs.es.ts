import type { en } from './size-docs.en.ts';

export const es: typeof en = {
  'size.docWarning':
    'Aviso {path}  {size} KB, más de unos {limit} KB: los agentes leen este archivo; {advice}',
  'size.docCritique': 'deja solo la revisión más reciente; las anteriores quedan en git.',
  'size.docChange': 'guarda el plan, no un registro de rondas: lo construido está en git.',
  'size.docOther':
    'divídelo por encabezados para que los agentes lean una sección, y deja el historial en git, no en el archivo.',
};
