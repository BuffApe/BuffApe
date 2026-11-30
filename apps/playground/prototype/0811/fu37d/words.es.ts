import type en from './words.en.ts';
export default {
  'fu37.drawn': 'Boceto · solo datos de ejemplo',
  'fu37.title': 'Prototipo',
  'fu37.intro':
    'Usa Guardar este paso, toma una instantánea, guarda sus archivos y registra una versión para revisar.',
  'fu37.source': 'Código guardado',
  'fu37.checkout': 'Copia de trabajo',
  'fu37.commit': 'Commit guardado',
  'fu37.unsaved': 'Hay cambios sin guardar. Usa Guardar este paso antes de tomar una instantánea.',
  'fu37.save': 'Guardar este paso',
  'fu37.snapshot': 'Tomar instantánea',
  'fu37.retry': 'Reintentar instantánea',
  'fu37.stop': 'Detener instantánea',
  'fu37.record': 'Registrar versión',
  'fu37.approve': 'Revisar y aprobar',
  'fu37.approval': 'Registrar la prueba no aprueba el diseño.',
  'fu37.status.idle': 'Todo listo para tomar una instantánea de este código guardado.',
  'fu37.status.serversNeeded':
    'Se necesitan los servidores de desarrollo. Inicia la app y la consola de esta copia en tu sesión de desarrollo y reintenta aquí.',
  'fu37.status.running':
    'Tomando una instantánea de este código guardado. Registrar versión espera el resultado.',
  'fu37.status.stopped':
    'Instantánea detenida. No se registró ninguna prueba válida. Reintenta cuando quieras.',
  'fu37.status.failed':
    'Algunas escenas fallaron. Corrígelas, guarda los cambios de código y reintenta.',
  'fu37.status.passed':
    'Todas las escenas pasaron para este código guardado. Puedes registrar una versión.',
  'fu37.status.recorded':
    'Versión registrada con esta instantánea. Está lista para su revisión; la aprobación sigue pendiente.',
  'fu37.mismatch':
    'Esta prueba corresponde a otro código guardado o copia de trabajo. Toma una nueva instantánea aquí antes de registrar.',
  'fu37.proof': 'Prueba de la instantánea',
  'fu37.failed': 'Escenas con fallos',
  'fu37.count': '{count} escenas necesitan atención.',
  'fu37.hold':
    'Registrar versión necesita una instantánea válida del código guardado y la copia que se muestran.',
  'fu37.mock': 'Controles del boceto · sin procesos ni aprobaciones reales',
  'fu37.finish': 'Ejemplo: todas las escenas pasan',
  'fu37.fail': 'Ejemplo: las escenas fallan',
  'fu37.servers': 'Ejemplo: servidores de desarrollo listos',
  'fu37.edit': 'Ejemplo: editar código',
  'fu37.next': 'Siguiente paso de ejemplo',
  'fu37.progress': 'Paso {at} de {total}',
  'fu37.play.record': 'Reproducir: guardar, tomar, registrar',
  'fu37.play.retry': 'Reproducir: requisitos y reintento',
  'fu37.play.stop': 'Reproducir: detener y reintentar',
  'fu37.state.idle': 'Listo',
  'fu37.state.unsaved': 'Código sin guardar',
  'fu37.state.serversNeeded': 'Servidores necesarios',
  'fu37.state.running': 'En curso',
  'fu37.state.stopped': 'Detenida',
  'fu37.state.failed': 'Escenas con fallos',
  'fu37.state.passed': 'Correcta',
  'fu37.state.stale': 'Prueba de código anterior',
  'fu37.state.otherCheckout': 'Prueba de otra copia',
  'fu37.state.recorded': 'Versión registrada',
} satisfies Record<keyof typeof en, string>;
