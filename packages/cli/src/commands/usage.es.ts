import type { en } from './usage.en.ts';

// Spanish words of usage.ts: `ape usage`.
export const es: typeof en = {
  'usage.help': 'Compartir el uso: muestra la respuesta y el registro, o lo activa o desactiva',
  'usage.on.help': 'Compartir eventos de uso (tu propio sí; nada lo activa por sí solo)',
  'usage.off.help': 'Dejar de compartir eventos de uso, al momento',
  'usage.log.help': 'Cada evento de uso hecho en este equipo, enviado o no',
  'usage.json': 'imprimir JSON',
  'usage.sample.help': 'Ejemplos de los eventos que se envían',
  'usage.reset.help': 'Crear un nuevo ID de instalación (el anterior deja de usarse)',
  'usage.forget.help': 'Borrar lo enviado con este ID de instalación y crear uno nuevo',
  'usage.answer.on': 'Compartir el uso está activado.',
  'usage.answer.off': 'Compartir el uso está desactivado.',
  'usage.answer.none':
    'Compartir el uso está desactivado: aún no has respondido. `ape usage on` lo activa.',
  'usage.switches': 'No se envía nada mientras {switches} esté definido.',
  'usage.empty': 'Aún no hay eventos.',
  'usage.line': '{at}  {state}  {name}  {props}',
  'usage.state.queued': 'en espera',
  'usage.state.sent': 'enviado',
  'usage.state.dropped': 'no enviado',
  'usage.turned.on':
    'Gracias. Compartir el uso está activado: eventos pequeños, nunca tu código, datos, prompts, nombres de archivo ni claves. `ape usage log` muestra cada uno.',
  'usage.turned.off': 'Compartir el uso está desactivado. No se envía nada más.',
  'usage.reset':
    'Se usa un nuevo ID de instalación. No se enviará nada de lo que esperaba con el anterior.',
  'usage.forgotten':
    'Se borró lo enviado con este ID de instalación, no se enviará nada de lo que esperaba y se usa un nuevo ID de instalación. Los eventos enviados con un ID que restableciste antes no se pueden borrar desde aquí.',
  'usage.forget.failed':
    'No se pudo contactar con {home}. No se borró nada, y no se envía nada hasta que se borre: ejecuta `ape usage forget` otra vez.',
  'usage.forget.pending':
    'Un borrado no ha terminado, así que no se envía nada con ningún ID. Ejecuta antes `ape usage forget` otra vez.',
  'usage.forget.off': 'El sitio del proyecto está desactivado (APE_COMMUNITY_URL está vacío).',
  'usage.ask.title': '¿Ayudas a dar forma al estudio mientras es joven?',
  'usage.ask.why':
    'Si dices que sí, envía pequeños eventos como estos, y nunca tu código, los datos de tu app,\ntus prompts, nombres de archivos ni claves:',
  'usage.ask.log':
    'Cada evento aparece en `ape usage log` en cuanto se envía; `ape usage off` lo desactiva cuando quieras.',
  'usage.ask.list': 'La lista de eventos: {url}',
  'usage.ask.question': '¿Compartir el uso? [s/N] ',
};
