// The playground's admin console: BuffCore's shell, the playground's product config, one product
// section (Playground › Notes) and its panel on a flag's page, and its extensions' sections.
import {
  type AdminOptions,
  createAdmin,
  isPrototypePage,
  withConsoleSettings,
} from '@buffcore/admin-shell';
import './fonts.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import product from '../../buffcore.config.ts';
import { theme } from '../../design/theme.ts';
import { listAllNotes } from '../../src/modules/notes/contract.ts';
import { AccountNotesTab } from './AccountNotesTab.tsx';
import { extensions } from './extensions.gen.ts';
import en from './i18n/en.ts';
import es from './i18n/es.json' with { type: 'json' };
import { NoteFlagScreen } from './NoteFlagScreen.tsx';
import { NotesScreen } from './NotesScreen.tsx';
import { TipView } from './TipView.tsx';

// The server's addresses and environment, read when the console starts (`/console.json`), so one
// build runs anywhere; in development, these.
const options = await withConsoleSettings<AdminOptions>({
  apiUrl: import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:4300',
  appUrl: import.meta.env.VITE_APP_URL ?? 'http://127.0.0.1:4302',
  product,
  theme,
  // The precision edition is dark first; the operator can flip to light in one tap.
  mode: 'dark',
  environment: import.meta.env.DEV ? 'development' : 'production',
  ...(import.meta.env.VITE_APE_RELEASE ? { release: import.meta.env.VITE_APE_RELEASE } : {}),
  catalogs: [{ en, es }],
  // The content kind the notes module publishes: its name, and how a version of it reads.
  contentKinds: { tip: { label: 'playground.content.tip', Render: TipView } },
  // A flag's page shows the note that raised it (or, for a report's flag, what was reported).
  inboxKinds: { flag: { Panel: NoteFlagScreen } },
  // A tab on People › Accounts: this account's notes.
  people: {
    accountTabs: [{ key: 'notes', label: 'playground.people.notes', screen: AccountNotesTab }],
  },
  // The extensions' sections, after the playground's (`ape add` writes the list).
  extensions,
  sections: [
    {
      key: 'playground',
      label: 'playground.rail.section',
      items: [
        {
          key: 'notes',
          path: '/playground/notes',
          label: 'playground.rail.notes',
          icon: 'book-open',
          roles: listAllNotes.roles,
          audit: true,
          screen: NotesScreen,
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
