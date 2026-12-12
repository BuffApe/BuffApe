import { zId } from '@buffcore/contracts';
import type { BlockDefinition } from '@buffcore/contracts/content';
import { z } from 'zod';

/** An image: an upload's ID and its alt text (empty for a picture that only decorates). */
export const image: BlockDefinition = {
  type: 'image',
  version: 1,
  settings: z.object({ uploadId: zId, alt: z.string().trim().max(500) }).strict(),
  labelKey: 'publish.blocks.image',
  uploads: ['uploadId'],
};
