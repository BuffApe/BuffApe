import type { en } from './migrate-create.en.ts';

export const es: Record<keyof typeof en, string> = {
  'migration.create.description': 'Genera una migración a partir de cambios en las entidades',
  'migration.create.wrote':
    'Se creó {file}. Añádelo a migrations/index.ts, revisa up y down y ejecuta up, down y up de nuevo.',
  'migration.create.unchanged': 'No hay cambios de esquema que guardar.',
  'migration.create.name':
    'Usa un nombre de migración con al menos una letra o un número. Omite las rutas y los caracteres de comandos.',
  'migration.create.module':
    'Elige un módulo de este producto con una carpeta de migraciones en la copia de trabajo actual.',
  'migration.create.turn':
    'Para crear migraciones en Studio hace falta un turno de programación activo.',
  'migration.create.worktree': 'Crea la migración dentro de la copia de trabajo de tu cambio.',
  'migration.create.busy':
    'Hay una escritura en curso. Vuelve a crear la migración cuando termine.',
  'migration.create.request': 'Studio no pudo leer la solicitud para crear la migración.',
  'migration.create.development': 'Crea las migraciones en un entorno de desarrollo o de pruebas.',
  'migration.create.noDatabase':
    'La base de datos de desarrollo está detenida o no responde. Iníciala y vuelve a intentarlo.',
  'migration.create.databaseSetup':
    'Revisa la configuración de la base de datos de desarrollo y vuelve a intentarlo.',
  'migration.create.failed':
    'No se pudo generar la migración. Revisa las entidades y migraciones del módulo y vuelve a intentarlo.',
  'migration.create.scratch':
    'Studio no pudo preparar una base de datos temporal. Comprueba que el usuario de desarrollo pueda crear bases de datos y roles.',
  'migration.create.unreachable':
    'Studio no pudo responder a la solicitud. Comprueba que esté abierto y vuelve a intentarlo.',
};
