import { errorOf, expectOk, type Send, StorageError, tags } from './s3.ts';

/** The size of a streamed object's parts: S3's smallest is 5 MiB (every part but the last). */
export const PART_BYTES = 8 * 1024 * 1024;

/** The stream in parts of exactly `size` bytes, the last one shorter; nothing for an empty stream. */
export async function* inParts(body: AsyncIterable<Uint8Array>, size: number) {
  let held: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of body) {
    for (let at = 0; at < chunk.length; ) {
      const take = Math.min(size - length, chunk.length - at);
      held.push(chunk.subarray(at, at + take));
      length += take;
      at += take;
      if (length === size) {
        yield Buffer.concat(held);
        held = [];
        length = 0;
      }
    }
  }
  if (length > 0) yield Buffer.concat(held);
}

/** S3's answer as a failure when it is one: CompleteMultipartUpload can say 200 and an error. */
async function answer(action: string, res: Response): Promise<string> {
  if (!res.ok) throw await errorOf(action, res);
  const xml = await res.text();
  if (xml.includes('<Error>'))
    throw new StorageError(action, res.status, tags(xml, 'Code')[0] ?? 'Error');
  return xml;
}

/**
 * Store a stream of unknown length, holding one part in memory at a time: a single PUT when it
 * fits in one part, else S3's multipart upload. A failure aborts the upload, so no part is kept,
 * and the object is not there (or is still the one before).
 */
export async function putStream(
  send: Send,
  key: string,
  body: AsyncIterable<Uint8Array>,
  type = 'application/octet-stream',
): Promise<void> {
  const parts = inParts(body, PART_BYTES);
  const first = await parts.next();
  let next = first.done ? first : await parts.next();
  const firstPart = first.done ? new Uint8Array(0) : first.value;
  if (next.done) return expectOk('put', await send('put', 'PUT', key, { body: firstPart, type }));

  const started = await answer('put', await send('put', 'POST', key, { query: 'uploads', type }));
  const uploadId = encodeURIComponent(tags(started, 'UploadId')[0] ?? '');
  try {
    const etags: string[] = [];
    const upload = async (part: Uint8Array) => {
      const query = `partNumber=${etags.length + 1}&uploadId=${uploadId}`;
      const res = await send('put', 'PUT', key, { query, body: part });
      if (!res.ok) throw await errorOf('put', res);
      await res.body?.cancel();
      etags.push(res.headers.get('etag') ?? '');
    };
    await upload(firstPart);
    while (!next.done) {
      await upload(next.value);
      next = await parts.next();
    }
    const list = etags.map(
      (etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`,
    );
    const xml = `<CompleteMultipartUpload>${list.join('')}</CompleteMultipartUpload>`;
    const query = `uploadId=${uploadId}`;
    await answer(
      'put',
      await send('put', 'POST', key, { query, body: Buffer.from(xml), type: 'application/xml' }),
    );
  } catch (error) {
    await send('put', 'DELETE', key, { query: `uploadId=${uploadId}` })
      .then((res) => res.body?.cancel())
      .catch(() => undefined);
    throw error;
  }
}
