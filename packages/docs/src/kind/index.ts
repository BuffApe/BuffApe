// The doc kind (contract 2): a page under /docs, rendered in the docs layout. The docs home is
// the doc whose path is `/docs` itself. Title and summary are the record's own; `group` and
// `order` place it in the sidebar (`src/nav/`).
import type { RecordKindDef } from '@buffcore/contracts/content';
import { z } from 'zod';

/** The kind's name: the key's own (`docs.`), as an extension's entries are. */
export const DOC_KIND = 'docs.doc';

/** Where docs live: the docs home is a doc at this path, every other doc under it. */
export const DOCS_PREFIX = '/docs';

export const docKind: RecordKindDef = {
  kind: DOC_KIND,
  layout: 'docs',
  pathPrefix: DOCS_PREFIX,
  listed: true,
  fields: {
    /** The sidebar group the doc sits in ("Reference"); without one, a loose link. */
    group: z.string().trim().min(1).max(80).optional(),
    /** Its place in its group, lowest first; docs without one follow, by title. */
    order: z.number().int().min(0).max(100_000).optional(),
  },
};
