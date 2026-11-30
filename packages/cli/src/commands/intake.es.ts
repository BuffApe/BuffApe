import type { en } from './intake.en.ts';

export const es: typeof en = {
  'intake.description': 'Claves de entrada de extensiones retiradas de esta versión',
  'intake.orphans': 'Listar extensiones retiradas con claves de entrada sin revocar; solo avisar',
  'intake.json': 'nombres de extensiones y cantidades como JSON, o null si no se pudo comprobar',
  'intake.revoke': 'Revocar las claves de entrada de una extensión retirada en esta base de datos',
  'intake.orphan':
    'Aviso: {extension} conserva {count} clave(s) de entrada sin revocar; ejecuta ape server revoke-intake {extension} <destination>.',
  'intake.revoked': 'Se revocaron {count} clave(s) de entrada de {extension}.',
  'intake.installed':
    '{extension} está compuesta en esta versión: revoca sus claves de entrada desde su sección de la consola.',
  'intake.unknown':
    'No se conocen claves de entrada para la extensión "{extension}" en esta base de datos.',
  'intake.unavailable':
    'Aviso: no se pudieron comprobar las claves de entrada. Ejecuta ape intake orphans en la versión en ejecución en el servidor.',
};
