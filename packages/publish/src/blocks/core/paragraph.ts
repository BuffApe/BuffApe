import type { BlockDefinition } from '@buffcore/contracts/content';
import { z } from 'zod';

/** A paragraph: its text in Markdown (inline marks, links, lists). */
export const paragraph: BlockDefinition = {
  type: 'paragraph',
  version: 1,
  settings: z.object({ text: z.string().max(20_000) }).strict(),
  labelKey: 'publish.blocks.paragraph',
};
