import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type Viewer, viewerSchema } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { z } from 'zod';
import { checkHeld } from '../git-safety.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { gitBinary, hostGitArgs, hostGitEnv } from '../safe-git.ts';
import { noteStudioWrite } from './chat/acp-hold.ts';
import type { UiIdentity } from './host.ts';
import { hostCall } from './host-call.ts';
import { en } from './host-save.en.ts';
import { es } from './host-save.es.ts';
import { receiptText, refusalCode } from './merge-authority.ts';
import type { SaveBody } from './save-body.ts';
import { type Git, gitFor } from './save-git.ts';
import { savePathReason } from './save-paths.ts';

export type HostSaveInput = Readonly<{
  step: SaveBody['step'] | 'prototype-version' | 'brand-approval' | 'places-approval';
  files: readonly Readonly<{ path: string; hash: string | null }>[];
  base: string;
  viewer: Readonly<Viewer>;
  signal: AbortSignal;
}>;
export type HostSaveAnswer =
  | { status: 'saved'; receipt: string }
  | { status: 'not_saved'; code: string }
  | { status: 'pending' };
/** Called once before publishing bytes or committing. Must be cancellation-safe. */
export type HostSave = (input: HostSaveInput) => Promise<HostSaveAnswer>;
export interface SaveConfiguration {
  readonly save?: HostSave;
  readonly saveTimeoutMs?: number;
}
export interface SaveSource extends SaveConfiguration {
  identity?: Pick<UiIdentity, 'viewer'>;
  hosted?: boolean;
  signal?: AbortSignal;
}
const messages = createI18n({ catalogs: [{ en, es }] });
export const saveHostT = (key: keyof typeof en, values?: Record<string, string>) =>
  messages.t(
    /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en',
    key,
    values,
  );
const reserved: Record<string, keyof typeof en> = {
  save_authority_error: 'ui.saveHost.error',
  save_authority_timeout: 'ui.saveHost.timeout',
  save_authority_invalid: 'ui.saveHost.invalid',
  save_artifact_changed: 'ui.saveHost.changed',
};
export const saveMessage = (code: string) =>
  saveHostT(
    Object.hasOwn(reserved, code) ? (reserved[code] as keyof typeof en) : 'ui.saveHost.refused',
    { code },
  );
export class HostSaveRefusal extends VersionRefusal {
  readonly answer: Exclude<HostSaveAnswer, { status: 'saved' }>;
  constructor(answer: Exclude<HostSaveAnswer, { status: 'saved' }>) {
    super(
      answer.status === 'pending' ? saveHostT('ui.saveHost.pending') : saveMessage(answer.code),
    );
    this.answer = answer;
  }
  result() {
    return { ok: false as const, ...this.answer, detail: this.message, error: this.message };
  }
}
export const saveRefused = (code: string) => new HostSaveRefusal({ status: 'not_saved', code });
export function saveTimeout(bound = 5_000): number {
  if (!Number.isInteger(bound) || bound < 1 || bound > 30_000)
    throw new Error(saveHostT('ui.saveHost.config'));
  return bound;
}
const answerSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('saved'), receipt: receiptText }),
  z.strictObject({ status: z.literal('not_saved'), code: refusalCode }),
  z.strictObject({ status: z.literal('pending') }),
]);
const refused = (code: string): HostSaveAnswer => ({ status: 'not_saved', code });
export const contentHash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
async function fileHash(root: string, path: string) {
  try {
    return contentHash(await readFile(join(root, path)));
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
    if (!(await lstat(join(root, path))).isDirectory()) throw error;
    // A saved directory is a gitlink; hash its new commit pointer, not its working files.
    const entry = await gitFor(root)(['ls-files', '--stage', '-z', '--', path]);
    if (!entry.startsWith('160000 ')) return null;
    return contentHash((await gitFor(join(root, path))(['rev-parse', '--verify', 'HEAD'])).trim());
  }
}
/**
 * Git's raw output, such as a blob's bytes, with safe-git.ts's settings (no hook runs; ape's own
 * GIT_DIR, work tree and index only), as the Save's own staging has them, so the bytes match.
 */
const gitBytes = (cwd: string, args: string[], env?: Record<string, string>) =>
  new Promise<Buffer>((resolve, reject) => {
    checkHeld(cwd); // not while an agent's turn has git's settings changed (git-hold.ts)
    const child = execFile(
      gitBinary(),
      hostGitArgs(args),
      {
        cwd,
        env: hostGitEnv(env),
        encoding: 'buffer',
        maxBuffer: Infinity,
        timeout: 120_000,
        windowsHide: true,
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
    child.stdin?.end();
  });
const blobHash = async (root: string, id: string) =>
  contentHash(await gitBytes(root, ['cat-file', 'blob', id]));
/**
 * Stage `content` the way a save does (an index read from `base`, then `git add`), in a
 * temporary work tree, so Git's filters and its keep-CRLF rule give the bytes it will commit.
 */
export async function stagedHash(
  root: string,
  base: string,
  path: string,
  content: string | Buffer,
) {
  const out = await gitFor(root)(['rev-parse', '--absolute-git-dir', '--show-prefix']);
  const [dir = '', prefix = ''] = out.split(/\r?\n/);
  const folder = await mkdtemp(join(tmpdir(), 'ape-save-'));
  const tree = join(folder, 'tree');
  const env = { GIT_DIR: dir, GIT_WORK_TREE: tree, GIT_INDEX_FILE: join(folder, 'index') };
  const git = (args: string[]) => gitBytes(tree, args, env);
  try {
    await mkdir(dirname(join(tree, prefix, path)), { recursive: true });
    await writeFile(join(tree, prefix, path), content);
    await git(base ? ['read-tree', base] : ['read-tree', '--empty']);
    await git(['--literal-pathspecs', 'add', '-A', '--', `${prefix}${path}`]);
    return contentHash(await git(['cat-file', 'blob', `:${prefix}${path}`]));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
/** What `tree` commits at each path: a blob's bytes, a gitlink's commit, null when absent. */
export async function treeHashes(root: string, git: Git, tree: string, paths: readonly string[]) {
  const hashes: (string | null)[] = [];
  for (const path of paths) {
    const entry = await git(['--literal-pathspecs', 'ls-tree', '-z', tree, '--', path]);
    const [, type, id = ''] = (entry.split('\t')[0] ?? '').split(' ');
    hashes.push(
      type === 'commit' ? contentHash(id) : type === 'blob' ? await blobHash(root, id) : null,
    );
  }
  return hashes;
}
const headOf = async (git: Git) =>
  (
    await git(['rev-parse', '--verify', 'HEAD']).catch((error: { code?: string | number }) => {
      if (error.code === 128) return '';
      throw error;
    })
  ).trim();

function saveViewer(source: SaveSource) {
  const parsed = viewerSchema.safeParse(source.identity?.viewer);
  if (!source.hosted || !parsed.success) throw saveRefused('save_authority_invalid');
  const viewer = parsed.data;
  if (Array.isArray(viewer.rights)) Object.freeze(viewer.rights);
  Object.freeze(viewer);
  return viewer;
}

/**
 * Asks about the bytes `told` hashes, which are the bytes Git commits. The returned check lets
 * only a tree holding exactly those bytes, on the same HEAD, be committed.
 */
export async function authorizeSave(
  root: string,
  git: Git,
  step: HostSaveInput['step'],
  base: string,
  paths: string[],
  source: SaveSource | undefined,
  told: () => Promise<readonly (string | null)[]>,
): Promise<((tree: string) => Promise<void>) | undefined> {
  const save = source?.save;
  if (!source || !save) return;
  const viewer = saveViewer(source);
  const before = await Promise.all(paths.map((path) => fileHash(root, path)));
  const hashes = await told();
  const files = Object.freeze(
    paths.map((path, i) => Object.freeze({ path, hash: hashes[i] ?? null })),
  );
  const answer = await hostCall(
    (signal) => save(Object.freeze({ step, files, base, viewer, signal })),
    (answer): HostSaveAnswer => {
      const parsed = answerSchema.safeParse(answer);
      if (!parsed.success) return refused('save_authority_invalid');
      const result = parsed.data;
      return result.status === 'not_saved' &&
        (Object.hasOwn(reserved, result.code) || result.code === 'level_elsewhere')
        ? refused('save_authority_invalid')
        : result;
    },
    (reason) => refused(`save_authority_${reason}`),
    saveTimeout(source.saveTimeoutMs),
    source.signal,
  );
  if (answer.status !== 'saved') throw new HostSaveRefusal(answer);
  const after = await Promise.all(paths.map((path) => fileHash(root, path)));
  if (
    source.signal?.aborted ||
    (await headOf(git)) !== base ||
    before.some((hash, i) => hash !== after[i])
  )
    throw saveRefused('save_artifact_changed');
  return async (tree) => {
    const committed = await treeHashes(root, git, tree, paths);
    if (
      source.signal?.aborted ||
      (await headOf(git)) !== base ||
      files.some((file, i) => file.hash !== committed[i])
    )
      throw saveRefused('save_artifact_changed');
  };
}

/** Prepared records stay in memory until the host accepts their exact bytes. */
export async function publishSave(
  root: string,
  step: HostSaveInput['step'],
  path: string,
  content: string | Buffer,
  source?: SaveSource,
  beforePublish?: () => unknown,
) {
  const git = gitFor(root);
  const reason = await savePathReason(root, [path]);
  if (reason) throw new VersionRefusal(reason);
  const base = await headOf(git);
  const committed =
    base && typeof content === 'string'
      ? await git(['show', `${base}:./${path}`]).catch(() => undefined)
      : undefined;
  const unchanged =
    base &&
    (await fileHash(root, path)) === contentHash(content) &&
    (await git(['diff', '--quiet', base, '--', path]).then(
      () => true,
      (error: { code?: number }) => {
        if (error.code === 1) return false;
        throw error;
      },
    ));
  const authorized =
    committed === content || unchanged
      ? undefined
      : await authorizeSave(root, git, step, base, [path], source, async () => [
          await stagedHash(root, base, path, content),
        ]);
  const unsafe = await savePathReason(root, [path]);
  if (unsafe) throw new VersionRefusal(unsafe);
  beforePublish?.();
  await mkdir(dirname(join(root, path)), { recursive: true });
  noteStudioWrite(join(root, path), content);
  await writeFile(join(root, path), content);
  return authorized;
}
