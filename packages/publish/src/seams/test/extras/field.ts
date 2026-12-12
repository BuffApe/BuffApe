// The `ape-content-field` skill's example, as a product writes it: a reading time on docs.
import { z } from 'zod';
// A product imports it from `@buffcore/docs`: publish's tests can't depend on docs.
import { DOC_KIND } from '../../../../../docs/src/kind/index.ts';
import { recordFields } from '../../../server.ts';

export const readingTime = recordFields.add({
  'extras.reading_time': {
    kind: DOC_KIND,
    fields: { reading_time: z.number().int().min(1).max(600).optional() },
  },
});
