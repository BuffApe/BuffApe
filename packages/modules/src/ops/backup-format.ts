import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { BackupError } from './backup-error.ts';

/**
 * A backup's bytes (`backups.ts` makes them, `restore.ts` reads them), written and read as a
 * stream, never whole in memory. In the bucket: `BUFFBAK3`, a 7-byte random prefix, then chunks of
 * 64 KiB, each encrypted with AES-256-GCM under the backup key with its own nonce (the prefix, the
 * chunk's number and whether it is the last) and its 16-byte tag. A chunk is checked before any of
 * it is used, and a backup cut short, reordered or changed fails as `wrong_key`.
 *
 * Inside, named parts in this order: `manifest` (JSON: when it was taken and each table's rows),
 * `database` (the `pg_dump`), each upload by its key (`uploads/…`), `files` (JSON: each upload
 * and its size), each container's volume (`volumes/<process>`, a tar) and `volumes` (JSON: each
 * volume and its size; a backup made before containers had volumes ends at `files`). A part is its name (2-byte length, UTF-8) and its bytes in pieces (4-byte
 * length each), ended by an empty piece, so a part's size need not be known before it is written.
 */

const MAGIC = Buffer.from('BUFFBAK3');
/** v0.6.0's backups, held whole in memory: still read (`unseal`), never written. */
const LEGACY = Buffer.from('MATABAK2');
const HEADER = MAGIC.length + 7;
const CHUNK = 64 * 1024;
const TAG = 16;
/** A piece of a part: what a part is cut into as it is written. */
const PIECE = 64 * 1024;

export interface Part {
  name: string;
  body: AsyncIterable<Uint8Array>;
}

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const nonce = (prefix: Buffer, index: number, last: boolean) =>
  Buffer.concat([prefix, u32(index), Buffer.from([last ? 1 : 0])]);

/** A part as bytes: its name, then its body in pieces, then an empty piece. */
export async function* part(name: string, body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>) {
  const bytes = Buffer.from(name);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  yield Buffer.concat([length, bytes]);
  for await (const chunk of body) {
    for (let at = 0; at < chunk.length; at += PIECE) {
      const piece = chunk.subarray(at, at + PIECE);
      yield Buffer.concat([u32(piece.length), piece]);
    }
  }
  yield u32(0);
}

/** Encrypt as it streams: the header, then each chunk, the last one marked. */
export async function* sealStream(key: Buffer, plain: AsyncIterable<Uint8Array>) {
  const header = Buffer.concat([MAGIC, randomBytes(HEADER - MAGIC.length)]);
  const prefix = header.subarray(MAGIC.length);
  let index = 0;
  const seal = (data: Buffer, last: boolean) => {
    const cipher = createCipheriv('aes-256-gcm', key, nonce(prefix, index++, last)).setAAD(header);
    return Buffer.concat([cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  };
  yield header;
  let held = Buffer.alloc(0);
  for await (const chunk of plain) {
    held = Buffer.concat([held, chunk]);
    // A full chunk waits until more follows: only the last one is marked last.
    while (held.length > CHUNK) {
      yield seal(held.subarray(0, CHUNK), false);
      held = held.subarray(CHUNK);
    }
  }
  yield seal(held, true);
}

const changed = () =>
  new BackupError(
    'wrong_key',
    'APE_BACKUP_KEY does not open the backup: it was made with another key, or changed since.',
  );

/** Decrypt as it streams, each chunk checked before it is passed on. */
async function* openStream(key: Buffer, header: Buffer, sealed: AsyncIterable<Uint8Array>) {
  const prefix = header.subarray(MAGIC.length);
  let index = 0;
  const open = (data: Buffer, last: boolean) => {
    if (data.length < TAG) throw changed();
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce(prefix, index++, last), {
        authTagLength: TAG,
      }).setAAD(header);
      decipher.setAuthTag(data.subarray(data.length - TAG));
      return Buffer.concat([
        decipher.update(data.subarray(0, data.length - TAG)),
        decipher.final(),
      ]);
    } catch {
      throw changed();
    }
  };
  let held = Buffer.alloc(0);
  for await (const chunk of sealed) {
    held = Buffer.concat([held, chunk]);
    while (held.length > CHUNK + TAG) {
      yield open(held.subarray(0, CHUNK + TAG), false);
      held = held.subarray(CHUNK + TAG);
    }
  }
  yield open(held, true);
}

/** Bytes read exactly as asked from a stream of chunks; running out early fails. */
class Reader {
  private held = Buffer.alloc(0);
  private readonly chunks: AsyncIterator<Uint8Array>;
  constructor(chunks: AsyncIterator<Uint8Array>) {
    this.chunks = chunks;
  }

  private async fill(n: number): Promise<boolean> {
    while (this.held.length < n) {
      const next = await this.chunks.next();
      if (next.done) return false;
      this.held = Buffer.concat([this.held, next.value]);
    }
    return true;
  }

  async atEnd(): Promise<boolean> {
    return !(await this.fill(1));
  }

  async read(n: number): Promise<Buffer> {
    if (n > 16 * 1024 * 1024 || !(await this.fill(n)))
      throw new BackupError('failed', 'The backup is not whole: it ends partway through.');
    const out = this.held.subarray(0, n);
    this.held = this.held.subarray(n);
    return out;
  }

  /** The rest of the stream as it comes: what is held first, then the chunks not read yet. */
  async *rest(): AsyncGenerator<Uint8Array> {
    if (this.held.length) yield this.held;
    this.held = Buffer.alloc(0);
    for (let n = await this.chunks.next(); !n.done; n = await this.chunks.next()) yield n.value;
  }
}

/** The parts, in order. Each part's body is read before the next; what is left of it is skipped. */
async function* parts(reader: Reader): AsyncGenerator<Part> {
  while (!(await reader.atEnd())) {
    const name = (await reader.read((await reader.read(2)).readUInt16BE(0))).toString('utf8');
    let finished = false;
    const piece = async () => {
      if (finished) return null;
      const n = (await reader.read(4)).readUInt32BE(0);
      if (n === 0) finished = true;
      return finished ? null : reader.read(n);
    };
    const body = {
      async *[Symbol.asyncIterator]() {
        for (let p = await piece(); p; p = await piece()) yield p;
      },
    };
    yield { name, body };
    while (await piece());
  }
}

/** A backup's parts from its stored bytes, a v0.6.0 one included (`legacyParts`). */
export async function* openBackupParts(
  key: Buffer,
  sealed: AsyncIterable<Uint8Array>,
): AsyncGenerator<Part> {
  const reader = new Reader(sealed[Symbol.asyncIterator]());
  const magic = await reader.read(MAGIC.length).catch(() => Buffer.alloc(0));
  if (magic.equals(LEGACY)) {
    const all = [magic];
    for await (const chunk of reader.rest()) all.push(Buffer.from(chunk));
    yield* legacyParts(unseal(key, Buffer.concat(all)));
    return;
  }
  if (!magic.equals(MAGIC)) {
    throw new BackupError(
      'failed',
      'This object is not a backup this version of BuffCore reads: one made before v0.6.0 was released, or not a backup.',
    );
  }
  const header = Buffer.concat([magic, await reader.read(HEADER - MAGIC.length)]);
  yield* parts(new Reader(openStream(key, header, reader.rest())[Symbol.asyncIterator]()));
}

/** What a backup holds besides its dump: when it was taken, and each table's rows in its snapshot. */
export interface Sealed {
  at: Date;
  counts: Record<string, number>;
  dump: Buffer;
}

/** A v0.6.0 backup as the parts a backup has now: no uploads. */
async function* legacyParts(backup: Sealed): AsyncGenerator<Part> {
  const one = (bytes: Uint8Array) => ({
    async *[Symbol.asyncIterator]() {
      yield bytes;
    },
  });
  const manifest = JSON.stringify({ at: backup.at, counts: backup.counts });
  yield { name: 'manifest', body: one(Buffer.from(manifest)) };
  yield { name: 'database', body: one(backup.dump) };
  yield { name: 'files', body: one(Buffer.from('[]')) };
}

/**
 * v0.6.0's format, whole in memory: `MATABAK2`, a 12-byte IV, the 16-byte tag, then encrypted:
 * the manifest's length (4 bytes), the manifest (`{ at, counts }`) and the dump. Only read now;
 * `seal` stays for tests of that.
 */
export function seal(key: Buffer, backup: Omit<Sealed, 'dump'>, dump: Uint8Array): Buffer {
  const manifest = Buffer.from(JSON.stringify({ at: backup.at, counts: backup.counts }));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(LEGACY);
  const body = [cipher.update(u32(manifest.length)), cipher.update(manifest), cipher.update(dump)];
  body.push(cipher.final());
  return Buffer.concat([LEGACY, iv, cipher.getAuthTag(), ...body]);
}

/** A v0.6.0 backup opened; another key, or a changed byte, is `wrong_key`. */
export function unseal(key: Buffer, sealed: Buffer): Sealed {
  let plain: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(8, 20), {
      authTagLength: TAG,
    }).setAAD(LEGACY);
    decipher.setAuthTag(sealed.subarray(20, 36));
    plain = Buffer.concat([decipher.update(sealed.subarray(36)), decipher.final()]);
  } catch {
    throw changed();
  }
  const end = 4 + plain.readUInt32BE(0);
  const manifest = JSON.parse(plain.subarray(4, end).toString()) as {
    at: string;
    counts: Record<string, number>;
  };
  return { at: new Date(manifest.at), counts: manifest.counts, dump: plain.subarray(end) };
}
