import { type GitObject, readObjects } from './milestone-blobs.ts';

interface Entry {
  id: string;
  name: string;
  tree: boolean;
}
/** Git tree objects use byte lengths and raw 20-byte object ids; file contents stay untouched. */
function entries(object: GitObject): Entry[] {
  const result: Entry[] = [];
  let offset = 0;
  while (offset < object.bytes.length) {
    const end = object.bytes.indexOf(0, offset);
    if (end < 0 || end + 21 > object.bytes.length) throw new Error('Unreadable plan tree');
    const header = object.bytes.subarray(offset, end).toString('utf8');
    const split = header.indexOf(' ');
    const mode = header.slice(0, split);
    if (mode !== '40000' && !['100644', '100755', '120000'].includes(mode))
      throw new Error('Unsupported plan entry');
    result.push({
      name: header.slice(split + 1),
      id: object.bytes.subarray(end + 1, end + 21).toString('hex'),
      tree: mode === '40000',
    });
    offset = end + 21;
  }
  return result;
}

export function changeTrees(root: string, initial: GitObject[]) {
  const trees = new Map<string, Entry[]>();
  let pending = [...new Map(initial.map((object) => [object.id, object])).values()];
  while (pending.length) {
    for (const object of pending) trees.set(object.id, entries(object));
    const children = [
      ...new Set(
        [...trees.values()].flatMap((items) =>
          items.filter((entry) => entry.tree && !trees.has(entry.id)).map((entry) => entry.id),
        ),
      ),
    ];
    pending = [...readObjects(root, children).values()].map((object) => {
      if (object?.kind !== 'tree') throw new Error('Missing plan tree');
      return object;
    });
  }
  const flat = new Map<string, { name: string; id: string }[]>();
  const files = (id: string): { name: string; id: string }[] => {
    if (!flat.has(id))
      flat.set(
        id,
        (trees.get(id) ?? []).flatMap((entry) =>
          entry.tree
            ? files(entry.id).map((child) => ({ ...child, name: `${entry.name}/${child.name}` }))
            : [entry],
        ),
      );
    return flat.get(id) as { name: string; id: string }[];
  };
  return {
    files,
    blobs: [
      ...new Set(
        [...trees.values()].flatMap((items) =>
          items
            .filter((entry) => !entry.tree && entry.name.endsWith('.md'))
            .map((entry) => entry.id),
        ),
      ),
    ],
  };
}
