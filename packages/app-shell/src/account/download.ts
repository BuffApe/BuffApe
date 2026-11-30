import { fillPath } from '@buffcore/contracts';
import { EXPORT_DOWNLOAD_PATH } from '@buffcore/contracts/privacy';
import { useState } from 'react';
import { useShell } from '../context.ts';

/**
 * Save a downloaded file. On the web, the browser's own download; a native app has no file
 * store in the shell yet, so it answers false there.
 */
export function saveFile(blob: Blob, name: string): boolean {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser has the file once the click ran; free it after.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * Downloading a ready export, signed in: the browser saves it; a refusal (expired, not ready)
 * calls `onRefused`, so the screen reads where the export stands.
 */
export function useExportDownload(onRefused: () => void) {
  const { api } = useShell();
  const [downloading, setDownloading] = useState(false);
  const download = (requestId: string) => {
    setDownloading(true);
    api
      .download(fillPath(EXPORT_DOWNLOAD_PATH, { requestId }))
      .then((zip) => saveFile(zip, `export-${new Date().toISOString().slice(0, 10)}.zip`))
      .catch(onRefused)
      .finally(() => setDownloading(false));
  };
  return { downloading, download };
}
