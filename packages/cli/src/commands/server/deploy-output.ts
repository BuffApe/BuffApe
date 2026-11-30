/** Hide the reserved intake result line while preserving ordinary progress and its line endings. */
export function progressOutput(write: (text: string) => void) {
  let pending = '';
  const print = (line: string) => {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object' && 'intakeOrphans' in value) return;
    } catch {
      // Ordinary progress text.
    }
    write(line);
  };
  return {
    data(chunk: string) {
      pending += chunk;
      let end = pending.indexOf('\n');
      while (end >= 0) {
        print(pending.slice(0, end + 1));
        pending = pending.slice(end + 1);
        end = pending.indexOf('\n');
      }
    },
    end() {
      if (pending) print(pending);
    },
  };
}
