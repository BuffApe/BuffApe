// The core blocks: a paragraph, a heading and an image, the example a piece's blocks copy.
// Publish brings them to every product (`blocksOf`); pieces reuse them and add only their own.
import { heading } from './heading.ts';
import { image } from './image.ts';
import { paragraph } from './paragraph.ts';

export { heading, image, paragraph };
export const coreBlocks = [paragraph, heading, image];
