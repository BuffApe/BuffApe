// Navigation's routes (contract 4's `update_navigation`, and the read the editor opens with), shared
// by the server (`nav/routes.ts` binds them) and the admin's screen. The body is contract 4's: a
// flat menu of at most 50 links, each to a record by ID (a rename or a move follows) or to a path
// on the site or an `http`/`https` address (`navHref`), and only the menus the frame draws.
import { route, zId, zLocale } from '@buffcore/contracts';
import {
  CONTENT_ACTIONS,
  MENU_KEYS,
  Navigation,
  UpdateNavigationBody,
} from '@buffcore/contracts/content';
import { z } from 'zod';

const BASE = '/v1/admin/ext/publish/navigation';

/** A menu as saved in one language, with the revision a save names. */
export const StoredMenu = z.object({
  key: z.enum(MENU_KEYS),
  locale: z.string(),
  revision: z.string(),
  navigation: Navigation,
  updatedAt: z.string(),
});
export type StoredMenu = z.infer<typeof StoredMenu>;

/** Where a record link leads in the language asked: its path, or null while it isn't live there. */
export const MenuTarget = z.object({
  itemId: zId,
  title: z.string().nullable(),
  href: z.string().nullable(),
  /** The language of a page shown in place from the default language. */
  locale: z.string().optional(),
});
export type MenuTarget = z.infer<typeof MenuTarget>;

export const getNavigation = route({
  name: 'get_navigation',
  roles: CONTENT_ACTIONS.list_records.roles,
  mcp: true,
  method: 'GET',
  path: BASE,
  query: z.object({ locale: zLocale.optional() }),
  response: z.object({
    locale: z.string(),
    /** The default language: a language without its own menu shows this one's. */
    fallback: z.string(),
    locales: z.array(z.string()),
    /** The menus saved in the language asked and in the default language. */
    menus: z.array(StoredMenu),
    targets: z.array(MenuTarget),
  }),
  description:
    'Read the menus (`top`, `footer`) saved in a language and in the default language, each with its `revision`, and where each record link leads there. A language with no menu of its own shows the default language’s. Send the `revision` with `update_navigation`.',
});

export const updateNavigation = route({
  name: 'update_navigation',
  roles: CONTENT_ACTIONS.update_navigation.roles,
  action: CONTENT_ACTIONS.update_navigation.action,
  mcp: true,
  method: 'PUT',
  path: BASE,
  body: UpdateNavigationBody,
  response: StoredMenu,
  description:
    'Replace one menu (`top` or `footer`) in one language; it goes live on every page at once. Each link has a `label` and either an `itemId` (a page, shown at its live path in the reader’s language) or an `href` (a path such as /pricing, or an http or https address); at most 50 links, in order. Send the `revision` you read (null for a language with no menu of its own); it is refused when someone saved since.',
});
