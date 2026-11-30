// {{name}}'s admin console: BuffCore's shell plus {{name}}'s own sections and screens.
import {
  type AdminOptions,
  createAdmin,
  isPrototypePage,
  withConsoleSettings,
} from '@buffcore/admin-shell';
import './fonts.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import product from '../../../buffcore.config.ts';
import { theme } from '../../../design/theme.ts';
import { listAllTasks } from '../../api/src/modules/tasks/contract.ts';
import { extensions } from './extensions.gen.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { TasksScreen } from './TasksScreen.tsx';

// The server's addresses and environment, read when the console starts (`/console.json`), so one
// build runs anywhere; in development, these.
const options = await withConsoleSettings<AdminOptions>({
  apiUrl: import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:{{block}}00',
  appUrl: import.meta.env.VITE_APP_URL ?? 'http://127.0.0.1:{{block}}02',
  product,
  theme,
  environment: import.meta.env.DEV ? 'development' : 'production',
  catalogs: [{ en, es }],
  // The extensions' sections, after {{name}}'s own (`ape add` writes the list).
  extensions,
  // {{name}}'s own sections and screens (the ape-admin-screen skill).
  sections: [
    {
      key: 'work',
      label: 'tasks.admin.section',
      items: [
        {
          key: 'tasks',
          path: '/work/tasks',
          label: 'tasks.admin.title',
          icon: 'list-checks',
          roles: listAllTasks.roles,
          screen: TasksScreen,
        },
      ],
    },
  ],
});

const root = createRoot(document.getElementById('root') as HTMLElement);

// Development only (and a version's static export, `ape prototype export`): the prototype viewer
// and the admin's scenes. Production builds drop this branch (`import.meta.env.DEV` is false
// there), and with it the viewer and the sample data.
if (import.meta.env.DEV && isPrototypePage(location.pathname)) {
  void import('./prototype/index.tsx').then(({ prototype }) => {
    const Prototype = prototype(options);
    root.render(
      <StrictMode>
        <Prototype />
      </StrictMode>,
    );
  });
} else {
  const Admin = createAdmin(options);
  root.render(
    <StrictMode>
      <Admin />
    </StrictMode>,
  );
}
