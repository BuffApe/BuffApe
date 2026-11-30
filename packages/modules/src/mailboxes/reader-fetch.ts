import { BODY_CHUNK } from './imap-client.ts';
import { validUid } from './imap-session.ts';
import type { Reader } from './reader.ts';
import { refuse } from './refusal.ts';

export const ROUND_UIDS = 50;
const BODY_MS = 120_000;

export async function metadata(reader: Reader, first: number, last: number) {
  const { session } = reader;
  return session.run(async () => {
    const rows = new Map<number, number>();
    const missingSizes = new Set<number>();
    let replies = 0;
    for await (const { uid, size } of session.client.fetch(
      `${first}:${last}`,
      { uid: true, size: true },
      { uid: true },
    )) {
      if (++replies > ROUND_UIDS * 2) return refuse('unavailable');
      if (size === undefined) {
        if (validUid(uid) && uid >= first && uid <= last) missingSizes.add(uid);
        continue; // An unsolicited flags update may not have a size.
      }
      if (!validUid(uid) || uid < first || uid > last || !Number.isSafeInteger(size) || size < 0)
        return refuse('unavailable');
      if (rows.has(uid) && rows.get(uid) !== size) return refuse('unavailable');
      rows.set(uid, size);
    }
    for (const uid of missingSizes) if (!rows.has(uid)) return refuse('unavailable');
    return [...rows].sort(([a], [b]) => a - b);
  });
}

/** Don't return any bytes until the exact UID's partial FETCH finishes successfully. */
type WithOrigin = { partialOrigins?: ReadonlyMap<string, number> };

async function partial(reader: Reader, uid: number, offset: number, length: number) {
  const { session, maxBytes } = reader;
  session.client.limitLiteral(length);
  try {
    return await session.run(async () => {
      session.client.expectLiteral?.({ uid, offset, remaining: maxBytes - offset });
      let match = false;
      let source: Buffer | undefined;
      let replies = 0;
      for await (const row of session.client.fetch(
        String(uid),
        { uid: true, source: { start: offset, maxLength: length } },
        { uid: true },
      )) {
        const { uid: repliedUid, source: bytes, partialOrigins } = row as typeof row & WithOrigin;
        if (++replies > 2 * ROUND_UIDS) return refuse('unavailable');
        if (repliedUid !== uid) {
          if (bytes !== undefined) return refuse('unavailable');
          continue;
        }
        match = true;
        if (bytes === undefined) continue;
        if (
          source ||
          !Buffer.isBuffer(bytes) ||
          bytes.length > length ||
          partialOrigins?.get('') !== offset
        )
          return refuse('unavailable');
        source = bytes;
        session.client.expectLiteral?.();
        session.client.limitLiteral(0);
      }
      if (match && !source) return refuse('unavailable');
      return source;
    });
  } finally {
    session.client.limitLiteral();
  }
}

export async function readBody(reader: Reader, uid: number): Promise<Buffer | 'size' | undefined> {
  const { session, maxBytes } = reader;
  return session.run(async () => {
    const chunks: Buffer[] = [];
    let size = 0;
    while (size <= maxBytes) {
      const length = Math.min(BODY_CHUNK, maxBytes + 1 - size);
      const chunk = await partial(reader, uid, size, length);
      if (chunk === undefined) return undefined; // Expunged before this FETCH completed.
      size += chunk.length;
      if (size > maxBytes) return 'size';
      chunks.push(chunk);
      if (chunk.length < length) return Buffer.concat(chunks, size);
    }
    return 'size';
  }, BODY_MS);
}
