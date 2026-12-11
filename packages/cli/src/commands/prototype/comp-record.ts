// The comp's approval record, `prototype/versions/comp.json`: inside the folder the file tools,
// the coding commands and the merge guard keep from agents, as version approvals are, and saved
// only as the studio's own isolated commit (`saveApprovalRecord`, subject COMP_SUBJECT). A record
// put there any other way, or edited after that commit, does not count.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Approval, approvalHolds, approvalSchema } from '@buffcore/contracts/approvals';
import { ApprovalRefusal, approvalRule, signApproval } from '../approval-rules.ts';
import { hostGitBytes } from '../safe-git.ts';
import { noteStudioWrite } from '../ui/chat/acp-hold.ts';
import { type CompSnapshot, newestComp } from './comp.ts';
import { compT } from './comp-words.ts';

export const COMP_FILE = 'prototype/versions/comp.json';
/** The subject of the one commit that may write the record (`stepMessage`). */
export const COMP_SUBJECT = 'prototype: approve the look';

export interface CompRecord {
  folder: string;
  approval: Approval;
}

const lf = (text: string) => text.replace(/\r\n/g, '\n');

/** The record as the approval commit left it: committed at HEAD by that commit, unchanged on disk. */
export function readCompApproval(root: string): CompRecord | undefined {
  try {
    const git = (args: string[]) => hostGitBytes(root, args).toString('utf8');
    const committed = git(['show', `HEAD:./${COMP_FILE}`]);
    const subject = git(['log', '-1', '--format=%s', 'HEAD', '--', `./${COMP_FILE}`]).trim();
    if (subject !== COMP_SUBJECT) return;
    if (lf(readFileSync(join(root, COMP_FILE), 'utf8')) !== lf(committed)) return;
    const record = JSON.parse(committed);
    const approval = approvalSchema.parse(record?.approval);
    if (typeof record.folder !== 'string' || approval.kind !== 'comp') return;
    return { folder: record.folder, approval };
  } catch {
    return;
  }
}

/** Whether a person's approval holds for this comp: its folder and the pictures it showed. */
export function compApproved(record: CompRecord | undefined, comp: CompSnapshot | undefined) {
  return (
    !!record &&
    !!comp &&
    record.folder === comp.folder &&
    approvalHolds(record.approval, new Date()) &&
    record.approval.signatures.every((s) => s.fingerprint === comp.fingerprint)
  );
}

export interface CompSigner {
  by: string;
  /** The commit checked out when the person approved. */
  commit: string;
  fingerprint: string;
  role?: string;
  /** Set when an agent asks: always refused, at every level. */
  agent?: string;
}

/**
 * A person approves the comp the page showed; an agent never does. Writes the record when `write`
 * (the studio's approval save commits it on its own); returns what the file holds.
 */
export function approveComp(root: string, signer: CompSigner, write = true): CompRecord {
  if (signer.agent !== undefined) throw new ApprovalRefusal(compT('comp.person'));
  const comp = newestComp(root);
  if (!comp) throw new ApprovalRefusal(compT('comp.missing'));
  if (!comp.report.scenes.length) throw new ApprovalRefusal(compT('comp.empty'));
  if (comp.fingerprint !== signer.fingerprint) throw new ApprovalRefusal(compT('comp.changed'));
  const earlier = readCompApproval(root);
  if (compApproved(earlier, comp)) throw new ApprovalRefusal(compT('comp.approved'));
  // A partial rule's signatures carry on for the same comp; a new comp starts a new approval.
  const previous =
    earlier?.folder === comp.folder &&
    earlier.approval.signatures.every((s) => s.fingerprint === comp.fingerprint)
      ? earlier.approval
      : undefined;
  const approval = signApproval(
    previous,
    'comp',
    {
      by: signer.by.trim(),
      at: new Date().toISOString(),
      commit: signer.commit,
      fingerprint: comp.fingerprint,
      ...(signer.role ? { role: signer.role } : {}),
    },
    approvalRule(root, 'comp'),
  );
  const record = { folder: comp.folder, approval };
  if (write) writeRecord(root, record);
  return record;
}

/**
 * A host authority's grant for the comp the page showed, recorded as the studio's own record: only
 * a person's signatures (no agent, no AI) on this comp's pictures. Writes it when `write`.
 */
export function compGrantRecord(root: string, approval: Approval, write = true): CompRecord {
  const comp = newestComp(root);
  if (!comp) throw new ApprovalRefusal(compT('comp.missing'));
  if (!comp.report.scenes.length) throw new ApprovalRefusal(compT('comp.empty'));
  if (compApproved(readCompApproval(root), comp)) throw new ApprovalRefusal(compT('comp.approved'));
  if (
    approval.kind !== 'comp' ||
    approval.signatures.some((s) => s.agent !== undefined || s.ai !== undefined)
  )
    throw new ApprovalRefusal(compT('comp.person'));
  if (approval.signatures.some((s) => s.fingerprint !== comp.fingerprint))
    throw new ApprovalRefusal(compT('comp.changed'));
  const record = { folder: comp.folder, approval };
  if (write) writeRecord(root, record);
  return record;
}

function writeRecord(root: string, record: CompRecord) {
  const file = join(root, COMP_FILE);
  mkdirSync(join(root, 'prototype', 'versions'), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  const text = `${JSON.stringify(record, null, 2)}\n`;
  writeFileSync(temporary, text);
  noteStudioWrite(file, text);
  renameSync(temporary, file);
}
