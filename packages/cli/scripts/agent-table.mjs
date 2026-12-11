// The agent table in Markdown, from AGENT_TABLE. --write refreshes the block in
// docs/BUILD_WITH_YOUR_AGENT.md; --compact prints the README's short table; no flag prints the block.
// Refresh the page: pnpm --filter @buffcore/cli docs:agents (this script with --write).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  agentTableBlock,
  agentTableMarkdown,
  TABLE_PAGE,
  withBlock,
} from '../src/commands/agents/table-docs.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);

if (args.includes('--write')) {
  const page = join(repo, TABLE_PAGE);
  writeFileSync(page, withBlock(readFileSync(page, 'utf8'), agentTableBlock()));
  console.log(`Refreshed the agent table in ${TABLE_PAGE}`);
} else if (args.includes('--compact')) {
  console.log(agentTableMarkdown(undefined, { compact: true }));
} else {
  console.log(agentTableBlock());
}
