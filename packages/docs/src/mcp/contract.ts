// The read-only docs tools (CT25): search the live docs and read one as Markdown, offered to the
// product's MCP server (`docs_search`, `docs_read_doc`) and its API. The product's MCP server is for
// signed-in staff only (an MCP client acts for an operator), so these are staff reads, open to
// the content roles (writer, editor, Owner); a public, signed-out docs MCP needs a kernel door that
// doesn't exist yet. Both answer published text only.
import { route, zLocale } from '@buffcore/contracts';
import { CONTENT_ROLES } from '@buffcore/contracts/content';
import { z } from 'zod';

const BASE = '/v1/admin/ext/docs';

export const SearchHit = z.object({
  title: z.string(),
  /** The doc's path as a reader of the asked language opens it (`/es/docs/install`). */
  path: z.string(),
  /** The doc's own language: the default one for a doc the asked language lacks. */
  locale: z.string(),
  section: z.string(),
  group: z.string().nullable(),
  snippet: z.string(),
});

export const searchDocsRoute = route({
  name: 'search',
  method: 'GET',
  path: `${BASE}/search`,
  roles: CONTENT_ROLES,
  mcp: true,
  query: z.object({
    q: z.string().max(1_000),
    locale: zLocale.optional(),
  }),
  response: z.object({ locale: z.string(), results: z.array(SearchHit) }),
  description:
    'Search the published docs by words, in a language (the default one when not given): at most 10 docs, best first, each with its title, path, section, group and a snippet. Drafts and docs taken down never match. Read one with docs_read_doc, passing its path.',
});

export const readDocRoute = route({
  name: 'read_doc',
  method: 'GET',
  path: `${BASE}/doc`,
  roles: CONTENT_ROLES,
  mcp: true,
  query: z.object({
    path: z.string().min(1).max(500),
    locale: zLocale.optional(),
  }),
  response: z.object({
    path: z.string(),
    locale: z.string(),
    title: z.string(),
    markdown: z.string(),
  }),
  description:
    'Read one published doc as Markdown, by its path (/docs/install) in a language (the default one when not given), or by a path docs_search answers (/es/docs/install), in its language; a doc not translated comes in the default language. Answers its title, its language and its Markdown; a draft or a path with no live doc is not found.',
});
