export interface SnapshotProgress {
  done: number;
  total?: number;
}

/** Count the snapshot command's existing header and completed-scene lines (en/es). */
export function snapshotProgress(publish: (progress: SnapshotProgress) => void) {
  let pending = '';
  let done = 0;
  let total: number | undefined;
  return (chunk: string) => {
    const lines = `${pending}${chunk}`.split('\n');
    pending = (lines.pop() ?? '').slice(-4096);
    for (const line of lines) {
      const captured =
        /^(?:Snapshot|Captura): (\d+)(?:\/(\d+))? (?:scenes completed|escenas completadas)\.$/u.exec(
          line,
        );
      if (captured) {
        done = Number(captured[1]);
        total = captured[2] === undefined ? undefined : Number(captured[2]);
        publish({ done, ...(total === undefined ? {} : { total }) });
        continue;
      }
      const header = /^Snapshot of (\d+) scenes:\s*$/.exec(line);
      if (header) total = Number(header[1]);
      else if (
        /^ {2}.+: [\d.,\u00a0\u202f]+ (?:problem|problema)\(s\)(?: \((?:retried once|un reintento)\))?\s*$/.test(
          line,
        )
      )
        done++;
      else continue;
      publish({ done, ...(total === undefined ? {} : { total }) });
    }
  };
}
