import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrototypeVersions } from '@buffcore/contracts/approvals';
import type { Chat, Viewer } from '@buffcore/contracts/workbench';
import type { HostApproval } from '../commands/ui/approval-authority.ts';
import type { TurnPerson } from '../commands/ui/chat/person.ts';
import { at, brief, commit, fixture, git, put, version } from './milestone-fixture.ts';

export const viewer = {
  name: 'Person',
  email: 'person@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
} satisfies Viewer;
export const person = (approval: HostApproval): TurnPerson => ({
  hosted: true,
  identity: { viewer },
  approval,
});
export const coding = { work: 'coding', change: 'C-001' } as Chat;
export const grant: HostApproval = async ({ artifact }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    signatures: [
      { by: viewer.email, at, commit: artifact.commit, fingerprint: artifact.fingerprint },
    ],
  },
});
export function boundaryFixture(ids = ['C-001']) {
  const { root } = fixture(ids);
  put(root, '.gitignore', '.ape/\n');
  for (const id of ids) put(root, `plan/changes/${id}-notes.md`, brief(id, 'First'));
  const source = commit(root);
  const report = JSON.stringify({
    commit: source,
    createdAt: at,
    design: 's',
    scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
    problems: [],
  });
  const data = '{"records":[],"relationships":[]}';
  put(root, `prototype/snapshots/${source}/report.json`, report);
  put(root, `prototype/snapshots/${source}/data.json`, data);
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const records = ids.map((id): PrototypeVersions => {
    const { covers: _covers, approval, ...draft } = version(source);
    draft.report = hash(report);
    draft.data = hash(data);
    if (!approval) throw new Error('Fixture approval');
    for (const signature of approval.signatures)
      signature.fingerprint = `${draft.report}:${draft.data}:${draft.design}`;
    const record = { change: id, versions: [draft], approved: { version: 1, approval } };
    put(root, `prototype/versions/${id}.json`, JSON.stringify(record));
    return record;
  });
  const ref = commit(root);
  return {
    root,
    source,
    ref,
    records,
    main: { ref, git: async (cwd: string, args: string[]) => git(cwd, ...args) },
  };
}
export const recordBytes = (root: string) =>
  readFileSync(join(root, 'prototype/versions/C-001.json'));
