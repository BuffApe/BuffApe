import type en from './words.en.ts';
export default {
  'fu47.why': '¿Por qué no está disponible?',
  'fu47.whyLabel': '¿Por qué no está disponible {control}?',
  'fu47.policyOn': 'Activada · solo lectura',
  'fu47.drawn': 'Boceto · solo restricciones de ejemplo',
  'fu47.title': '¿Qué está disponible en este estudio?',
  'fu47.intro':
    'Cada control no disponible muestra el motivo a su lado. Usa Tab para llegar a ¿Por qué no está disponible? y leer la explicación.',
  'fu47.frame': 'Navegación del estudio',
  'fu47.agents': 'Agentes · Quién hace qué',
  'fu47.project': 'Cambiar de proyecto',
  'fu47.help': 'Ayuda',
  'fu47.live': 'En producción',
  'fu47.chats': 'Chats de agentes',
  'fu47.validation': 'Validar con un agente distinto al que escribió el código',
  'fu47.fallback': 'Si un agente no puede ejecutarse, el predeterminado lo sustituye',
  'fu47.cause.setup': 'Pendiente de configuración',
  'fu47.cause.rights': 'Falta el permiso necesario',
  'fu47.cause.unknown': 'Estado desconocido',
  'fu47.cause.notBuilt': 'Aún no está implementado aquí',
  'fu47.cause.external': 'Se controla fuera de este estudio',
  'fu47.reason.project':
    'El cambio de proyecto aún no está implementado en este estudio. Continúa en el proyecto actual.',
  'fu47.reason.help':
    'La Ayuda del estudio aún no está implementada. Este control no abre ningún panel de ayuda.',
  'fu47.reason.chats':
    'La pestaña Chats de agentes aún no está implementada. Quién hace qué sigue disponible.',
  'fu47.reason.setup':
    'La puesta en producción necesita un destino configurado, una dirección válida y verificaciones aprobadas. Completa esos requisitos antes de que una persona con permiso decida publicar.',
  'fu47.reason.rights':
    'Esta persona de ejemplo no tiene permiso para publicar. Pide a alguien que ya lo tenga que revise la publicación; este control no puede concederlo.',
  'fu47.reason.unknown':
    'El estudio no puede confirmar los requisitos ni tu permiso para publicar. Desconocido no significa listo. Confirma los datos antes de decidir.',
  'fu47.reason.validation':
    'Esta política de ejemplo está activada. El estudio no la modifica. Un nivel de desarrollo no concede permisos ni sustituye las aprobaciones de personas designadas.',
  'fu47.reason.fallback':
    'Esta política de ejemplo está activada. El estudio no la modifica. Las publicaciones, los despliegues, el dinero y las acciones de producción esperan a una persona con los permisos necesarios.',
  'fu47.boundary':
    'Un nivel no concede permisos. Estos controles de ejemplo no pueden publicar, cambiar políticas ni conceder permisos.',
  'fu47.controls': 'Controles del boceto · solo datos de ejemplo',
  'fu47.state.setup': 'Producción: falta configuración',
  'fu47.state.rights': 'Producción: falta permiso',
  'fu47.state.unknown': 'Producción: datos desconocidos',
  'fu47.play': 'Leer los controles no disponibles',
  'fu47.next': 'Siguiente explicación',
  'fu47.progress': 'Explicación {at} de {total}',
} satisfies Record<keyof typeof en, string>;
