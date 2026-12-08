import type { en } from './tells.en.ts';

export const es: typeof en = {
  'design.hint': 'Sugerencia {location}  {detail}',
  'design.moreHints': ' (y {count} más)',
  'design.titles': 'Todos los títulos llevan un icono delante. Deja algunos títulos sin icono.',
  'design.mono':
    'La prosa usa repetidamente una fuente monoespaciada. Usa la fuente del cuerpo de texto.',
  'design.chips':
    'Cada fila de esta lista lleva una etiqueta. Muéstralas solo donde aporten información.',
  'design.cards':
    'Hay varias tarjetas dentro de otras. Usa espacio o un separador dentro de la tarjeta exterior.',
  'design.tints': 'Las filas usan fondos de varios colores. Dales un fondo común.',
  'design.width':
    'La pantalla tiene un ancho máximo reducido. Diseña una disposición propia para pantallas anchas.',
  'design.font':
    'No se encontró cómo se carga ni se incluye la fuente {family}. Cárgala junto con las fuentes de la aplicación.',
  'design.starter':
    'El tema aún tiene el color de marca del tema inicial {base}, así que el producto se parece a todos los que partieron de él. Dale uno propio (la skill ape-design-system, «Choose a direction»).',
  'design.journeyRole':
    'Aviso {file}  el recorrido {journey} no nombra un rol: di para quién es, una de las personas de plan/journeys.md.',
  'design.reference':
    'La imagen de referencia {path} no está en este equipo. Vuelve a capturarla o quita su línea.',
  'design.contractSize':
    'Aviso design/DESIGN.md  {size} KB, más de unos {limit} KB: deja en el contrato solo sus reglas y pasa las especificaciones de cada pantalla a design/screens.md, una sección "## <pantalla>" por pantalla.',
  'design.sectionSize':
    'Aviso design/DESIGN.md  la sección "{heading}" tiene {size} KB, más de unos {limit} KB: pasa las especificaciones de cada pantalla a design/screens.md, una sección "## <pantalla>" por pantalla.',
};
