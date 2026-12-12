// A medium's picture for the console, and an upload: the uploads module's file routes, signed in
// as every call is (they speak bytes, not JSON, so they sit outside the route schemas).
import { useAdmin } from '@buffcore/admin-shell';
import { UPLOAD_FILE_PATH, UPLOAD_PATH } from '@buffcore/contracts/uploads';
import { ApiCallError, type Client } from '@buffcore/sdk';
import { useEffect, useState } from 'react';
import { idPath } from '../ids.ts';
import { MEDIA_KIND } from './kind.ts';

/** A medium's file path, or null for anything but an upload's ID (a pasted block's, say). */
export const mediaPath = (uploadId: unknown) => idPath(UPLOAD_FILE_PATH, 'uploadId', uploadId);

/** A ready medium's picture as a URL for `<img>`, or undefined while it loads or isn't ready. */
export function useMediaSrc(uploadId: string | undefined): string | undefined {
  const { api } = useAdmin();
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const path = mediaPath(uploadId);
    if (!path) return;
    let url: string | undefined;
    let gone = false;
    api.download(path).then(
      (blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      },
      () => setSrc(undefined),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [api, uploadId]);
  return mediaPath(uploadId) ? src : undefined;
}

/**
 * The pictures content media may be. It follows the upload kind the product registers for content
 * media (the playground's `content_media` takes these); change both together.
 */
export const MEDIA_TYPES = 'image/png,image/jpeg';

/** Upload a picture as content media through the API client; answers the new upload's ID. */
export async function uploadFile(api: Pick<Client, 'fetch'>, file: File): Promise<string> {
  const res = await api.fetch(UPLOAD_PATH.replace(':kind', MEDIA_KIND), {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; code?: string };
  if (!res.ok || !body.id)
    throw new ApiCallError(res.status, { code: body.code ?? `http_${res.status}`, ...body });
  return body.id;
}
