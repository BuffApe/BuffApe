import { milestoneGit } from './milestone-git.ts';

const MAX_FILE = 4 * 1024 * 1024;
export interface GitObject {
  id: string;
  kind: string;
  bytes: Buffer;
}
/** Deduplicate content before reading it. The limit is per requested file, never the whole plan. */
export function readBlobs(root: string, requests: string[]): Map<string, string | null> {
  const values = new Map<string, string | null>();
  for (const [request, object] of readObjects(root, requests))
    values.set(
      request,
      object?.kind === 'blob' ? object.bytes.toString('utf8').replace(/\r\n/g, '\n') : null,
    );
  return values;
}

export function readObjects(root: string, requests: string[]): Map<string, GitObject | null> {
  const values = new Map<string, GitObject | null>();
  if (!requests.length) return values;
  const checked = milestoneGit(root, ['cat-file', '--batch-check'], `${requests.join('\n')}\n`)
    .toString('utf8')
    .trimEnd()
    .split('\n');
  const objects = new Map<string, { size: number; kind: string }>();
  const ids = requests.map((_request, index) => {
    const match = /^([a-f0-9]{40}) (\w+) (\d+)$/.exec(checked[index] ?? '');
    if (!match) return null;
    const size = Number(match[3]);
    const kind = match[2] as string;
    if (kind === 'blob' && size > MAX_FILE) throw new Error('Plan file exceeds its read limit');
    const id = match[1] as string;
    objects.set(id, { size, kind });
    return id;
  });
  const contents = readContents(root, objects);
  for (const [index, request] of requests.entries())
    values.set(request, contents.get(ids[index] ?? '') ?? null);
  return values;
}

function readContents(
  root: string,
  objects: Map<string, { size: number; kind: string }>,
): Map<string, GitObject> {
  const values = new Map<string, GitObject>();
  if (!objects.size) return values;
  const limit = [...objects.values()].reduce((sum, object) => sum + object.size + 128, 1);
  const bytes = milestoneGit(
    root,
    ['cat-file', '--batch'],
    `${[...objects.keys()].join('\n')}\n`,
    limit,
  );
  let offset = 0;
  for (const [id, { size, kind }] of objects) {
    const end = bytes.indexOf(10, offset);
    if (
      bytes.subarray(offset, end).toString('utf8') !== `${id} ${kind} ${size}` ||
      end + size + 1 >= bytes.length
    )
      throw new Error('Unreadable plan blob');
    const start = end + 1;
    values.set(id, { id, kind, bytes: bytes.subarray(start, start + size) });
    offset = start + size + 1;
  }
  return values;
}
