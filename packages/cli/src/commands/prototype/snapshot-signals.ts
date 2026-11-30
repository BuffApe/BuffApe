// A snapshot stopped by a signal (Ctrl+C, a closed terminal, the studio's Stop that can be caught)
// takes its servers down with it and lets go of its locks. A hard kill (SIGKILL) cannot be caught.
const CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;

/**
 * Run `cleanup` once on the first of those signals, then exit with the signal's conventional code.
 * Returns the way to stop listening.
 */
export function exitOnSignals(
  cleanup: () => void,
  exit: (code: number) => void = (code) => process.exit(code),
): () => void {
  const listeners = Object.entries(CODES).map(([name, code]) => {
    const listener = () => {
      try {
        cleanup();
      } finally {
        exit(code);
      }
    };
    process.once(name as NodeJS.Signals, listener);
    return [name as NodeJS.Signals, listener] as const;
  });
  return () => {
    for (const [name, listener] of listeners) process.removeListener(name, listener);
  };
}
