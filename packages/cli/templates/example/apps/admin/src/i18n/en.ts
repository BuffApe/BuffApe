/** {{name}}'s admin strings: the English source. Each other language is in `<code>.json`; Spanish is written already, for `pnpm ape i18n add es`. */
export default {
  // The `support` role that tasks' admin route names (declared in apps/api/src/app.ts)
  'admin.roles.support': 'Support',
  'tasks.admin.section': 'Work',
  'tasks.admin.title': 'Tasks',
  'tasks.admin.added': 'Added',
  'tasks.admin.task': 'Task',
  'tasks.admin.empty': 'No tasks yet.',
} satisfies Record<string, string>;
