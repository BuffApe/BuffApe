import type { Viewer } from '@buffcore/contracts/workbench';

/**
 * Trusted host code on the same page. This interface is not an isolation boundary. A place with a
 * subject passes it third, as plain JSON (`HostSubjects`); other places pass two arguments.
 */
export interface StudioHostPartModule {
  // biome-ignore lint/suspicious/noConfusingVoidType: a host mount may return nothing or its cleanup.
  mount(element: HTMLElement, viewer: Viewer, subject?: unknown): void | (() => void);
}

export async function loadHostPart(source: string): Promise<StudioHostPartModule> {
  const module: unknown = await import(/* @vite-ignore */ source);
  if (!module || typeof (module as StudioHostPartModule).mount !== 'function')
    throw new Error('A host module must export mount');
  return module as StudioHostPartModule;
}
