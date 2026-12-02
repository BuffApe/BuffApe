/**
 * A reply's scene link: `#/prototype?scene=<key>` opens Prototype with that scene in the preview.
 * The preview takes the scene once and puts the address back to `#/prototype`, so the same link
 * works again after the person moves on.
 */
export const sceneHref = (key: string) => `#/prototype?scene=${encodeURIComponent(key)}`;

/** The scene an address asks the preview for, if any. */
export function addressedScene(hash: string): string | undefined {
  const match = /^#\/prototype\?(.*)$/.exec(hash);
  const scene = match ? new URLSearchParams(match[1]).get('scene') : null;
  return scene || undefined;
}

/** The page part of an address: `#/prototype?scene=x` is the Prototype page. */
export const addressPath = (hash: string) => hash.split('?')[0] ?? hash;
