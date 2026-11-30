import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AGENTS_FILE_LIMIT, type AgentsFileBytes, mainAgentsFile } from './agents-main-file.ts';

type State = Exclude<AgentsFileBytes, Buffer> | 'BYTES';

// Rows: working copy. Columns: main.
// Over 1 MiB: a file this size or a non-file is not compared.
// Only BYTES vs TOO-BIG proves a difference without comparing their contents.
// A nonzero Git exit or stderr overflow means NOT-A-FILE: that entire column stays quiet.
const DIFFERENCE: Record<State, Record<State, boolean | 'compare'>> = {
  ABSENT: { ABSENT: false, BYTES: false, 'NOT-A-FILE': false, 'TOO-BIG': false },
  BYTES: { ABSENT: false, BYTES: 'compare', 'NOT-A-FILE': false, 'TOO-BIG': true },
  'NOT-A-FILE': { ABSENT: false, BYTES: false, 'NOT-A-FILE': false, 'TOO-BIG': false },
  'TOO-BIG': { ABSENT: false, BYTES: true, 'NOT-A-FILE': false, 'TOO-BIG': false },
};

function workingFile(root: string): AgentsFileBytes {
  try {
    const path = join(root, 'plan/agents.md');
    const stat = statSync(path);
    if (!stat.isFile()) return 'NOT-A-FILE';
    if (stat.size > AGENTS_FILE_LIMIT) return 'TOO-BIG';
    const bytes = readFileSync(path);
    return bytes.length > AGENTS_FILE_LIMIT ? 'TOO-BIG' : bytes;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'ABSENT' : 'NOT-A-FILE';
  }
}

/** CRLF -> LF is the only normalization; every other byte, including a BOM, counts. */
function lf(bytes: Buffer): Buffer {
  const result = Buffer.allocUnsafe(bytes.length);
  let length = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) continue;
    result[length++] = bytes[i] as number;
  }
  return result.subarray(0, length);
}

export async function agentsDiffer(root: string, committed?: AgentsFileBytes): Promise<boolean> {
  const working = workingFile(root);
  const main = committed ?? (await mainAgentsFile(root));
  const decision =
    DIFFERENCE[Buffer.isBuffer(working) ? 'BYTES' : working][
      Buffer.isBuffer(main) ? 'BYTES' : main
    ];
  if (decision !== 'compare') return decision;
  return Buffer.isBuffer(working) && Buffer.isBuffer(main) && !lf(working).equals(lf(main));
}
