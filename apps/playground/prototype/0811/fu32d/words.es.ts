import type en from './words.en.ts';

export default {
  'fu32.title': 'Resumen · preguntas abiertas',
  'fu32.drawn': 'Boceto · solo opciones de ejemplo',
  'fu32.level': 'Nivel de aprobación: Guía',
  'fu32.boundary':
    'Elige por mí no cambia tu nivel de aprobación ni da permiso para decisiones ni acciones futuras.',
  'fu32.empty': 'No hay preguntas abiertas',
  'fu32.emptyHelp': 'No hay nada que responder aquí. Continúa con tu resumen guardado.',
  'fu32.pilot': '¿Con qué hito debemos empezar?',
  'fu32.invite': '¿Cómo invitamos a los primeros fundadores?',
  'fu32.success': '¿Qué significaría tener éxito en tu primer mes?',
  'fu32.suggestion': 'Empieza con una pequeña prueba piloto antes de abrir a todos.',
  'fu32.inviteSuggestion': 'Invita personalmente a unos pocos fundadores y pregunta qué necesitan.',
  'fu32.answer': 'Responder en el chat',
  'fu32.choose': 'Elegir por mí',
  'fu32.pending': 'Eligiendo una respuesta a esta pregunta…',
  'fu32.result': 'Respuesta sugerida para esta pregunta',
  'fu32.change': 'Cambiar esta respuesta en el chat',
  'fu32.failed':
    'No se eligió ninguna respuesta. Tu pregunta sigue abierta. Reintenta o responde en el chat.',
  'fu32.retry': 'Reintentar esta elección',
  'fu32.composer': 'Tu respuesta',
  'fu32.chatHelp':
    'Continúa esta pregunta en el chat. Este boceto guarda tus palabras solo en memoria.',
  'fu32.mock': 'Estados y recorridos del prototipo',
  'fu32.state.empty': 'Sin preguntas',
  'fu32.state.choice': 'Opciones pendientes',
  'fu32.state.text': 'Pregunta de texto libre',
  'fu32.state.pending': 'Elección en curso',
  'fu32.state.delegated': 'Respuesta sugerida',
  'fu32.state.failed': 'Elección fallida',
  'fu32.journey.success': 'Repetir: elegir una y luego cambiarla',
  'fu32.journey.retry': 'Repetir: elección fallida y reintento',
  'fu32.next': 'Siguiente paso del recorrido',
  'fu32.count': 'Solicitudes de elección: {count}',
} satisfies Record<keyof typeof en, string>;
