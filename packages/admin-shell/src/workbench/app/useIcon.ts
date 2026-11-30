import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import { type StudioActions, studioRefusal } from './actions.ts';

/** One read per fingerprint for this studio session, including when navigating between pages. */
export function useIcon(fingerprint: string | undefined, read: StudioActions['readIcon']) {
  const [icon, setIcon] = useState<{ fingerprint: string; src: string; read: typeof read }>();
  useEffect(() => {
    if (!fingerprint || !read) return;
    const request = new AbortController();
    let src: string | undefined;
    void read(request.signal)
      .then((blob) => {
        if (!blob || request.signal.aborted) return;
        src = URL.createObjectURL(blob);
        setIcon({ fingerprint, src, read });
      })
      .catch(() => {
        // The placeholder is still available if the file moved before it could be read.
      });
    return () => {
      request.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [fingerprint, read]);
  return icon && icon.fingerprint === fingerprint && icon.read === read ? icon.src : undefined;
}

export function useIconUpload(upload: StudioActions['uploadIcon']) {
  const t = useT();
  const [refused, setRefused] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const failure = t('studio.start.icon.uploadFailed');
  return {
    refused,
    onUpload:
      upload && !uploading
        ? async (file: File) => {
            setUploading(true);
            setRefused(undefined);
            try {
              const answer = await upload(file);
              setRefused(studioRefusal(answer) ?? (answer === undefined ? failure : undefined));
            } catch {
              setRefused(failure);
            } finally {
              setUploading(false);
            }
          }
        : undefined,
  };
}
