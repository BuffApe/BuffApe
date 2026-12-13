import type { en } from './community.en.ts';

export const es: Record<keyof typeof en, string> = {
  'community.letter.help':
    'Suscríbete a la carta de los constructores con este correo, o `no` para que no se vuelva a preguntar',
  'community.letter.arg': 'tu correo, o no',
  'community.letter.sent':
    'Enviado. Revisa tu correo: nada empieza hasta que hagas clic en el enlace que enviamos a {email}.',
  'community.letter.no': 'Anotado: sin carta. El corazón del estudio no volverá a preguntar.',
  'community.letter.invalid': '{email} no es una dirección de correo. No se envió nada.',
  'community.letter.failed':
    'No se pudo contactar con {home}. No se envió nada; inténtalo más tarde.',
  'community.off':
    'La casa del proyecto está desactivada (APE_COMMUNITY_URL está vacía). No se envió nada.',
  'community.star.help':
    'Guarda tu respuesta sobre la estrella en GitHub: done (la diste, o ya la tenías) o no',
  'community.star.arg': 'done o no',
  'community.star.done': 'Gracias. El estudio no volverá a pedir una estrella.',
  'community.star.no': 'Anotado. El estudio no volverá a pedir una estrella.',
  'community.answer': 'Responde {wanted}.',
  'create.star':
    '{name} es de código abierto: {url}\nUna estrella allí ayuda a que otros lo encuentren.',
  'community.cue':
    'Cuando tengas un minuto: tres preguntas opcionales sobre BuffCore (compartir el uso, la carta, una estrella). Pregunta a tu agente, o ejecuta `ape usage sample`, `ape letter <correo>` o `ape letter no`, y `ape star done` o `ape star no`.',
  'community.agentTurn':
    '`ape {command}` no se ejecuta en un turno de un agente en el estudio: la persona lo responde en el propio estudio (el corazón, Datos de uso en Ajustes o la hoja del informe).',
};
