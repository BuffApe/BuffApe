export const en = {
  'extension.config.literal': 'Cannot read {part} in buffcore.config.ts as a literal.',
  'extension.migrate.option': 'skip applying migrations (run ape migrate when ready)',
  'extension.migrate.skipped': 'Skipped migrations. Run ape migrate to apply them.',
  'extension.migrate.failed': 'The migration failed.',
  'extension.migrate.clash': 'Migration {id} is claimed by both {first} and {second}.',
  'extension.migrate.rename':
    'If it is the same extension under a new name, record the new name: run `{sql}` on the database; otherwise remove one of the two packages.',
  'extension.remove.missing':
    'Load {owner} as {key} before removing it so ape can check for its tables.',
  'extension.install.failed': 'pnpm install failed: {reason}',
  'extension.install.output': 'see its output above.',
  'extension.add.installFailed':
    '{name} install failed: {reason}. apps/api/package.json and pnpm-lock.yaml were put back.',
  'extension.add.notInstalled': "{name} didn't install: check its name, then run ape add again.",
};
