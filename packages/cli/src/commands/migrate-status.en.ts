export const en = {
  'migration.status.missing': 'applied here, not in this code: {id}',
  'migration.status.reset':
    'Reset this development database to seed data with `pnpm ape seed --reset`.',
  'migration.status.scenario':
    'Reset this development database to seed data with `pnpm ape seed --reset <scenario>`. Use a seed scenario from this product.',
  'migration.status.manual': 'Recreate this development database, then run `pnpm ape migrate`.',
  'migration.status.operator': 'Ask the person who runs this database.',
};
export const es: typeof en = {
  'migration.status.missing': 'aplicada aquí, ausente en este código: {id}',
  'migration.status.reset':
    'Restablece esta base de datos de desarrollo a los datos de ejemplo con `pnpm ape seed --reset`.',
  'migration.status.scenario':
    'Restablece esta base de datos de desarrollo a los datos de ejemplo con `pnpm ape seed --reset <scenario>`. Usa un escenario de ejemplo de este producto.',
  'migration.status.manual':
    'Vuelve a crear esta base de datos de desarrollo y ejecuta `pnpm ape migrate`.',
  'migration.status.operator': 'Consulta a la persona que gestiona esta base de datos.',
};
