import type { en } from './prune.en.ts';

export const es: typeof en = {
  'prune.help':
    'Quita las carpetas de capturas guardadas que ninguna versión nombra (conserva la más reciente, la de HEAD y las que tienen cambios sin guardar); su historial queda en git',
  'prune.dryRunHelp': 'lista lo que se quitaría, sin quitar nada',
  'prune.jsonHelp': 'el resultado en JSON; sale con 0 si terminó, 2 si no pudo ejecutarse',
  'prune.unreadable': 'No se pudo leer {file}: corrígelo y vuelve a ejecutar prune.',
  'prune.nothing':
    'No hay nada que quitar: cada carpeta de capturas guardada la nombra una versión, es la más reciente, la de HEAD o tiene cambios sin guardar.',
  'prune.wouldRemove':
    '{count, plural, one {Se quitaría # carpeta de capturas} other {Se quitarían # carpetas de capturas}} que ninguna versión nombra: {folders}. Ejecuta sin --dry-run para quitarlas.',
  'prune.removed':
    '{count, plural, one {Se quitó # carpeta de capturas} other {Se quitaron # carpetas de capturas}} que ninguna versión nombra: {folders}. Guarda el borrado en un commit: su historial queda en git.',
};
