export const en = {
  'migration.create.description': 'Generate a migration from entity changes',
  'migration.create.wrote':
    'Wrote {file}. Add it to migrations/index.ts, review up and down, then run up, down and up again.',
  'migration.create.unchanged': 'There are no schema changes to write.',
  'migration.create.name':
    'Use a migration name with at least one letter or number. Leave out paths and command characters.',
  'migration.create.module':
    'Choose a module in this product with a migrations folder in the current worktree.',
  'migration.create.turn': 'Migration creation in Studio needs an active coding turn.',
  'migration.create.worktree': 'Run migration creation inside your change’s worktree.',
  'migration.create.busy': 'A write is in progress. Run migration creation again when it finishes.',
  'migration.create.request': 'Studio could not read the migration request.',
  'migration.create.development': 'Create migrations in a development or test environment.',
  'migration.create.noDatabase':
    'The development database is not running or cannot be reached. Start it and try again.',
  'migration.create.databaseSetup': 'Check the development database settings and try again.',
  'migration.create.failed':
    'Migration generation failed. Check the module’s entities and migrations, then try again.',
  'migration.create.scratch':
    'Studio could not set up a temporary database. Check that the development database user can create databases and roles.',
  'migration.create.unreachable':
    'Studio could not answer the migration request. Check that it is running and try again.',
};
