import { mergePreviewSchema, workbenchApi } from '@buffcore/contracts/workbench';

export function mergePreviewRead(fetch: typeof globalThis.fetch, headers: Record<string, string>) {
  return async (change: string, signal: AbortSignal) => {
    try {
      const response = await fetch(`${workbenchApi.mergePreview}/${encodeURIComponent(change)}`, {
        headers,
        signal,
      });
      if (response.ok) {
        const preview = mergePreviewSchema.parse(await response.json());
        if (preview.change === change) return preview;
      }
    } catch {
      // The detail shows the unavailable state without reusing another change's preview.
    }
  };
}
