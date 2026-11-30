/**
 * Every browser store throws, as when third-party storage is blocked in a frame: reading the
 * property itself raises a SecurityError. Returns a function that puts the real ones back.
 */
export function blockStorage(): () => void {
  const blocked = () => {
    throw new DOMException('Access is denied for this document.', 'SecurityError');
  };
  const targets: [object, string][] = [
    [window, 'localStorage'],
    [window, 'sessionStorage'],
    [window, 'indexedDB'],
    [document, 'cookie'],
  ];
  const saved = targets.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name));
  for (const [owner, name] of targets)
    Object.defineProperty(owner, name, { configurable: true, get: blocked, set: blocked });
  return () => {
    targets.forEach(([owner, name], index) => {
      const own = saved[index];
      if (own) Object.defineProperty(owner, name, own);
      else delete (owner as Record<string, unknown>)[name];
    });
  };
}
