// The guard every body passes before the draft keeps it: a block with a missing or malformed ID
// gets a fresh one, a repeated ID is renumbered, and a version that isn't a whole number from 1 is
// the block's current one. Whatever a paste brought in, a save is never refused for its IDs.
import { type BlockDefinitions, type SavedBlock, zBlockId } from '@buffcore/contracts/content';

export const freshId = (): string => crypto.randomUUID();

/** The body with sound IDs and versions; blocks already sound come back as they were. */
export function soundBody(
  body: readonly SavedBlock[],
  defs: BlockDefinitions,
  fresh: () => string = freshId,
): SavedBlock[] {
  const seen = new Set<string>();
  return body.map((block) => {
    const okId = zBlockId.safeParse(block.id).success && !seen.has(block.id as string);
    const okVersion = Number.isInteger(block.version) && block.version >= 1;
    const id = okId ? (block.id as string) : fresh();
    seen.add(id);
    if (okId && okVersion) return block;
    return {
      ...block,
      id,
      version: okVersion ? block.version : (defs.get(block.type)?.version ?? 1),
    };
  });
}
