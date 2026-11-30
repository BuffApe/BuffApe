export const changeTrailerLine = /^Change: (C-[0-9]{3,})$/;

/** Git normalizes trailer lines. Require the same line in the raw message when it is available. */
export function changeTrailers(block: string, message?: string): string[] {
  const lines = block.split(/\r?\n/);
  const written = message === undefined ? undefined : new Set(message.split('\n'));
  const ids: string[] = [];
  for (const [at, line] of lines.entries()) {
    const id = changeTrailerLine.exec(line)?.[1];
    if (id && (!written || written.has(line)) && !/^[ \t]/.test(lines[at + 1] ?? '')) ids.push(id);
  }
  return ids;
}
