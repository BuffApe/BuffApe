import type en from './words.en.ts';
export default {
  'fu40.drawn': 'Prototipo · solo datos de ejemplo',
  'fu40.title': 'Continuar tras una operación rechazada',
  'fu40.intro':
    'La solicitud original fue rechazada. Revisa lo ocurrido antes de elegir cómo seguir.',
  'fu40.previous': 'Rechazo original',
  'fu40.operation': 'Operación solicitada',
  'fu40.kind.command': 'Leer los datos del prototipo',
  'fu40.kind.file': 'Editar el componente de bienvenida',
  'fu40.kind.setup': 'Leer los datos del prototipo',
  'fu40.kind.secret': 'Leer la configuración privada',
  'fu40.kind.unknown': 'Escribir el dibujo de bienvenida',
  'fu40.reason.command':
    'El ejecutor local se detuvo antes de aceptar este comando de lectura ya permitido. No produjo ningún resultado.',
  'fu40.reason.file':
    'Este archivo está fuera del ámbito de edición permitido en esta sesión. No se hizo ningún cambio.',
  'fu40.reason.setup':
    'Las herramientas locales del proyecto no están disponibles. El comando no se ejecutó.',
  'fu40.reason.secret':
    'Esta sesión no tiene acceso a la configuración privada. Su contenido está oculto.',
  'fu40.reason.unknown':
    'El ejecutor informó de un rechazo sin indicar el motivo. No hay una escritura terminada confirmada.',
  'fu40.help.command':
    'Reintentar envía el mismo comando de lectura con el mismo acceso. No puede conceder permisos.',
  'fu40.help.file':
    'Continúa sin esta edición. Una persona autorizada debe resolver el ámbito de edición fuera del estudio antes de retomar este trabajo.',
  'fu40.help.setup':
    'En tu terminal habitual de desarrollo, completa la preparación local documentada del proyecto. Vuelve aquí y reintenta el mismo comando de lectura. Esta pantalla no puede realizar la preparación.',
  'fu40.help.secret':
    'Continúa sin leer la configuración privada. Mantén los secretos en su ubicación configurada; no los pegues ni copies en esta sesión o árbol de trabajo.',
  'fu40.help.unknown':
    'Continúa sin esta escritura y pide a la persona responsable del ejecutor local que lo investigue fuera del estudio. Aquí no hay una solución conocida que ofrecer.',
  'fu40.status.refused': 'Rechazada · sin completar',
  'fu40.status.retrying': 'Reintento pendiente · aún sin resultado',
  'fu40.status.succeeded': 'Reintento de ejemplo completado',
  'fu40.status.skipped': 'Omitida · sin completar',
  'fu40.retry': 'Reintentar la misma operación',
  'fu40.continue': 'Continuar sin esta operación',
  'fu40.pending':
    'Esperando un resultado para esta operación. Aún no se ha confirmado su finalización.',
  'fu40.success':
    'El ejecutor de ejemplo devolvió un resultado correcto para este reintento exacto. No se ejecutó ningún comando real.',
  'fu40.skipped':
    'La operación sigue sin terminar. Continúa la conversación sin dar por hechos sus resultados ni cambios.',
  'fu40.attempt': 'Intento de reintento {count}',
  'fu40.mock': 'Controles del dibujo · resultados simulados',
  'fu40.state.command': 'Lectura rechazada',
  'fu40.state.file': 'Edición rechazada',
  'fu40.state.setup': 'Preparación externa necesaria',
  'fu40.state.secret': 'Configuración privada rechazada',
  'fu40.state.unknown': 'Rechazo desconocido',
  'fu40.state.retrying': 'Reintento pendiente',
  'fu40.state.succeeded': 'Reintento de ejemplo correcto',
  'fu40.state.skipped': 'Operación omitida',
  'fu40.sampleOk': 'Resultado de ejemplo: correcto',
  'fu40.sampleNo': 'Resultado de ejemplo: otro rechazo',
  'fu40.play.retry': 'Reproducir reintento y rechazo',
  'fu40.play.skip': 'Reproducir continuación sin secretos',
  'fu40.play.setup': 'Reproducir regreso de la preparación externa',
  'fu40.progress': 'Paso {at} de {total}',
  'fu40.next': 'Siguiente paso de ejemplo',
} satisfies Record<keyof typeof en, string>;
