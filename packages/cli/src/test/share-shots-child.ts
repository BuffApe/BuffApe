// A process that shares one finished snapshot: `node share-shots-child.ts <root> <snapshot folder>`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shareShots } from '../commands/prototype/snapshot-shared-shots.ts';

const [root, folder] = process.argv.slice(2) as [string, string];
await shareShots(root, folder, JSON.parse(readFileSync(join(folder, 'report.json'), 'utf8')));
