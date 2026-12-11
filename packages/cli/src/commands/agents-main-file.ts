import { readAuthoritySync } from './authority-read.ts';
import { authorityRev } from './ui/chat/acp-hold.ts';

export const AGENTS_FILE_LIMIT = 1024 * 1024;
export type AgentsFileBytes = Buffer | 'ABSENT' | 'NOT-A-FILE' | 'TOO-BIG';

/**
 * One committed contents read, shared by launch, who's settings and the difference notice: main's
 * file read verified (authority-read.ts). One that is missing, damaged, forged or held (`GitBusy`)
 * is not a file; after a check that could not finish, there is none. Synchronous under the hood:
 * kept by commit, a read runs git only once per commit of main.
 */
export async function mainAgentsFile(root: string): Promise<AgentsFileBytes> {
  if (!authorityRev(root)) return 'ABSENT';
  try {
    // From the product folder, including products in a repository subfolder.
    const { bytes } = readAuthoritySync(root, 'plan/agents.md');
    if (!bytes) return 'NOT-A-FILE';
    return bytes.length > AGENTS_FILE_LIMIT ? 'TOO-BIG' : bytes;
  } catch {
    return 'NOT-A-FILE';
  }
}
