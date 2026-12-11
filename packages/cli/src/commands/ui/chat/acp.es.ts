import type { en } from './acp.en.ts';

export const es: Record<keyof typeof en, string> = {
  'acp.signedOut':
    'El agente no ha iniciado sesión. Inicia sesión con sus propios pasos y vuelve a intentarlo.',
  'acp.old':
    'Esta versión del agente es demasiado antigua para el estudio. Actualízala y vuelve a intentarlo.',
  'acp.noResume':
    'El agente no puede continuar una conversación anterior. Empieza un chat nuevo para seguir trabajando.',
  'acp.crashed': 'El agente se detuvo inesperadamente antes de terminar.',
  'acp.refusal': 'El agente se negó a hacer esta petición.',
  'acp.cancelled': 'El turno se detuvo.',
  'acp.noImages': 'El agente no acepta imágenes, así que las imágenes adjuntas se dejaron fuera.',
  'acp.protocol': 'El estudio no pudo entender la respuesta del agente.',
  'acp.mode':
    'El agente no ofrece ningún modo que pregunte antes de actuar, así que el estudio no empezó el turno.',
  'acp.timeout': 'El agente tardó demasiado, así que el turno se detuvo.',
  'acp.line.config': 'Ajustes en uso: modo {mode}, modelo {model}, esfuerzo {effort}.',
  'acp.line.notApplied': 'El agente no aplicó estos ajustes: {settings}.',
  'acp.line.unknownMode':
    'El agente mantuvo un modo que el estudio no conoce ({mode}), así que puede actuar sin preguntar. Desde aquí el estudio lo usa como mucho en Tú conduces.',
  'acp.line.noMode':
    'El agente no ha dicho en qué modo trabaja, así que puede actuar sin preguntar. Desde aquí el estudio lo ejecuta como mucho en Tú conduces.',
  'acp.line.review': 'Este agente se usa en Revisión: aún no está en Piloto automático.',
  'acp.line.unreliable':
    'Este agente puede actuar sin preguntar, así que el estudio lo usa como mucho en Tú conduces.',
  'acp.line.usage': 'Uso informado por el agente: {used} de {size} tokens.',
  'acp.line.usageCost': 'Uso informado por el agente: {used} de {size} tokens, costo {cost}.',
  'acp.line.default': 'predeterminado',
  'acp.line.freshNext':
    'La sesión del agente no se puede guardar, así que el próximo turno empieza una conversación nueva.',
  'acp.leftRunning': 'ape: sigue en marcha, su identidad no está probada: pid {pid} {name}',
};
