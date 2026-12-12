import type { en } from './publish-check.en.ts';

export const es: typeof en = {
  'publish.description': 'Contenido publicado: la comprobación que ejecuta un despliegue',
  'publish.check':
    'Comprobar cada registro publicado y borrador con los bloques y campos de esta versión; solo lee',
  'publish.json': 'el resultado como una línea de JSON',
  'publish.none': 'Este producto no tiene contenido publicado: no hay nada que comprobar.',
  'publish.passed':
    'Se comprobaron {checked} versión(es) de registros con la versión {release}: todas encajan ({upgraded} se mejorarán al leerse y guardarse).',
  'publish.acceptNewer':
    'aceptar registros guardados por una versión más reciente (para volver atrás): sus bloques nuevos no se muestran hasta que vuelva',
  'publish.accepted':
    'Aceptado: {count} versión(es) de registros guardadas por una versión más reciente que {release}. Sus bloques nuevos no se muestran ni se pueden editar hasta que vuelva esa versión; no se pierde nada.',
  'publish.newer':
    'Rechazado: {count} versión(es) de registros se guardaron con una versión de este producto más reciente que {release}:',
  'publish.newerFix':
    'Para volver atrás de todos modos, despliega con --accept-newer-content: sus bloques nuevos no se muestran ni se pueden editar hasta que vuelva la versión más reciente; no se pierde nada.',
  'publish.refused':
    'Rechazado: la versión {release} no puede mejorar {count} versión(es) de registros:',
  'publish.failure':
    '  {kind} {locale} {path} ({state}, elemento {itemId}, versión {versionId}): {problems}',
  'publish.more': '  …y {count} más.',
  'publish.fix':
    'Corrige la mejora del bloque (o los registros indicados) y vuelve a comprobar; no se cambió nada y la versión en marcha sigue sirviendo.',
};
