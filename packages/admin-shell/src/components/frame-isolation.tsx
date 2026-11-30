import { createContext, type ReactNode } from 'react';

export const FrameIsolation = createContext<{ reason: string } | null>(null);
/** The studio's scene tools share the app frame's containment, including comparisons. */
export function IsolatedFrames({ reason, children }: { reason: string; children: ReactNode }) {
  return <FrameIsolation value={{ reason }}>{children}</FrameIsolation>;
}
export function isolatedFrameAllowed(src: string, parent: string): boolean {
  try {
    const url = new URL(src, parent);
    const studio = new URL(parent);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.host !== studio.host &&
      !(studio.protocol === 'https:' && url.protocol === 'http:')
    );
  } catch {
    return false;
  }
}
