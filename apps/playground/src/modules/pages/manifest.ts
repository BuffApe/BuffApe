import { recordKind } from '@buffcore/publish';
import { defineModule } from '@buffcore/server';

/** The playground's own pages: one record kind on publish, at any free path, in the site layout. */
export default defineModule({
  key: 'pages',
  description: "The product's own pages, written in the console's block editor.",
  contributes: [...recordKind({ kind: 'page', layout: 'site', fields: {} })],
});
