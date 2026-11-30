import type en from './words.en.ts';
export default {
  'fu39.drawn': 'Dibujo · datos de ejemplo',
  'fu39.title': 'Trabajo',
  'fu39.intro': 'Elige un cambio y después construye su versión del prototipo aprobada.',
  'fu39.changes': 'Cambios',
  'fu39.change.welcome': 'Una bienvenida más clara para nuevos miembros',
  'fu39.change.details': 'Una página de detalle legible con un título traducido más largo',
  'fu39.clear': 'Quitar selección',
  'fu39.selected': 'Cambio seleccionado',
  'fu39.version': 'Versión {version} del prototipo',
  'fu39.status.no-change': 'Primero elige un cambio',
  'fu39.status.missing': 'Crea el prototipo de este cambio',
  'fu39.status.unapproved': 'Esta versión necesita aprobación',
  'fu39.status.ready': 'Listo para programar esta versión',
  'fu39.status.unknown': 'Se desconoce el estado del prototipo',
  'fu39.reason.no-change':
    'Para programar hace falta seleccionar un cambio. Elige uno en Cambios para ver qué necesita.',
  'fu39.reason.missing':
    'Este cambio aún no tiene prototipo. Abre su paso Prototipo para dibujarlo y revisarlo antes de programar.',
  'fu39.reason.unapproved':
    'La versión actual no tiene una aprobación correspondiente. Abre el paso Prototipo de este cambio para revisar esa versión.',
  'fu39.reason.ready':
    'La versión actual del prototipo del cambio seleccionado está aprobada. Se programará exactamente este cambio y esta versión.',
  'fu39.reason.unknown':
    'No podemos confirmar el prototipo ni la aprobación de este cambio. Abre su paso Prototipo para revisarlo antes de programar.',
  'fu39.open': 'Abrir el paso Prototipo de este cambio',
  'fu39.compose': 'Abrir el editor de programación',
  'fu39.composer': 'Editor de programación',
  'fu39.message': '¿Qué hay que programar para este cambio?',
  'fu39.send': 'Poner en cola la solicitud de ejemplo',
  'fu39.queued':
    'Solicitud de ejemplo en cola para {change}, versión {version}. No se ejecutó ningún agente.',
  'fu39.prototype': 'Prototipo',
  'fu39.prototypeCopy':
    'Este dibujo muestra el destino del cambio seleccionado. En este paso se crea el prototipo y una persona lo aprueba antes de programar.',
  'fu39.back': 'Volver a Trabajo',
  'fu39.mock': 'Controles del dibujo · solo datos sintéticos',
  'fu39.sampleReady': 'Cargar una versión aprobada de ejemplo',
  'fu39.state.no-change': 'Sin cambio seleccionado',
  'fu39.state.missing': 'Falta el prototipo',
  'fu39.state.unapproved': 'Versión sin aprobar',
  'fu39.state.ready': 'Listo para construir',
  'fu39.state.unknown': 'Datos desconocidos',
  'fu39.state.old-version': 'Versión anterior aprobada',
  'fu39.state.composer-empty': 'Editor sin selección',
  'fu39.state.composer-ready': 'Editor con selección aprobada',
  'fu39.play.prepare': 'Recorrer la preparación y programación',
  'fu39.play.switch': 'Recorrer un cambio de selección',
  'fu39.next': 'Siguiente acción de ejemplo',
  'fu39.progress': 'Acción de ejemplo {at} de {total}',
} satisfies Record<keyof typeof en, string>;
