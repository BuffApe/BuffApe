import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type PrototypeVersions, prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import { ApprovalRefusal as VersionRefusal } from '../approval-rules.ts';
import { t } from './messages.ts';

const recordPath = (root: string, change: string) => {
  if (!/^C-\d{3,}$/.test(change)) throw new VersionRefusal(t('prototype.unknown', { change }));
  return join(root, 'prototype', 'versions', `${change}.json`);
};

/** The pre-milestone reader, byte-for-byte; never parse a legacy change header here. */
export function readVersions(root: string, change: string): PrototypeVersions {
  const path = recordPath(root, change);
  if (!existsSync(path)) return { change, versions: [] };
  const record = prototypeVersionsSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (record.change !== change) throw new Error(t('prototype.record', { change }));
  return record;
}
