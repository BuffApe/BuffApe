import type { BlockDefinition } from '@buffcore/contracts/content';
import { z } from 'zod';

/** A heading inside the body: level 2 to 4 (the record's title is the page's one level 1). */
export const heading: BlockDefinition = {
  type: 'heading',
  version: 1,
  settings: z
    .object({ level: z.number().int().min(2).max(4), text: z.string().trim().min(1).max(200) })
    .strict(),
  labelKey: 'publish.blocks.heading',
};
