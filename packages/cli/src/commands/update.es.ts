import type { en } from './update.en.ts';

export const es: typeof en = {
  'update.line':
    'Ya está {name} {latest} (tienes {current}): {counts}. ape upgrade --check muestra qué trae.',
  'update.lineNoHighlights': 'Ya está {name} {latest} (tienes {current}). Qué trae: {link}',
  'update.new': '{count, number} {count, plural, one {novedad} other {novedades}}',
  'update.better': '{count, number} {count, plural, one {mejora} other {mejoras}}',
  'update.fixed': '{count, number} {count, plural, one {arreglo} other {arreglos}}',
  'update.security': '{count, number} de seguridad',
  'update.kind.new': 'Nuevo',
  'update.kind.better': 'Mejor',
  'update.kind.fixed': 'Arreglado',
  'update.kind.security': 'Seguridad',
  'update.upToDate': '{name} {current} es la versión más nueva.',
  'update.unreachable':
    'No se pudo contactar con {registry} para buscar una versión más nueva. No se cambió nada.',
  'update.stepsNone': 'Actualizar: nada que hacer a mano.',
  'update.steps':
    'Actualizar: tu agente tiene pasos que hacer de {count, plural, one {# versión} other {# versiones}}: {list}. ape upgrade los muestra, del más antiguo al más nuevo.',
  'update.stepsMany':
    'Antes de la 1.0 una versión puede romper cosas: cada una de estas versiones trae sus propios pasos, así que no es un solo paso.',
  'update.older':
    'Las versiones anteriores a estas, y sus pasos, están en las notas completas: {link}',
  'update.fullNotes': 'Notas completas: {link}',
  'update.checkFlag':
    'Mostrar qué hay de nuevo desde la versión de este producto y si necesita pasos; no cambia nada',
  'update.toFlag': 'la versión, p. ej. 0.6.0 o v0.6.0, o latest para la más nueva',
  'update.needsTo':
    'Indica una versión con --to <versión> (o --to latest), o pregunta con --check.',
  'update.noLatest':
    'No se pudo leer la versión más nueva en {registry}. Indica una con --to <versión>.',
};
