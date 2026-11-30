import type { en } from './revoke-intake.en.ts';

export const es: typeof en = {
  'server.intake.description':
    'Revocar las claves de entrada de una extensión retirada en un destino SSH',
  'server.intake.identity': 'la clave SSH, como ssh -i',
  'server.intake.acting': 'Revocando las claves de entrada de {extension} en {destination}.',
  'server.intake.invalid': 'Indica la clave de una extensión y un destino SSH; no se cambió nada.',
  'server.intake.product': '{name} no es un nombre de producto aceptado por server setup.',
  'server.intake.stopped':
    'No hay una versión de la API en ejecución en este servidor; no se revocó nada.',
  'server.intake.busy':
    'Hay otro despliegue de {name} en ejecución en este servidor: vuelve a intentarlo cuando termine.',
};
