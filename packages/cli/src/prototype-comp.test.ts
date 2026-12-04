import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Scene, Scenes } from '@buffcore/config';
import { approvalSchema } from '@buffcore/contracts/approvals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brokenRecords } from './commands/change-merge-records.ts';
import { newestComp } from './commands/prototype/comp.ts';
import {
  approveComp,
  COMP_FILE,
  COMP_SUBJECT,
  compApproved,
  readCompApproval,
} from './commands/prototype/comp-record.ts';
import { inputsFingerprint } from './commands/prototype/snapshot-completion.ts';
import { runScenes } from './commands/prototype/snapshot-setup.ts';
import { APPROVAL_PATH, codingWriteDenied } from './commands/ui/chat/permissions.ts';
import { compApproval } from './commands/ui/comp-approval.ts';
import { compPicture, compReply, prototypeCompRoutes } from './commands/ui/prototype-comp-route.ts';
import { prototypeSceneReader } from './commands/ui/prototype-scenes-read.ts';
import type { UiRequest } from './commands/ui/routes.ts';

let root: string;
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const put = (name: string, text: string | Buffer) => {
  mkdirSync(join(root, name, '..'), { recursive: true });
  writeFileSync(join(root, name), text);
};
const scene = (key: string, frame: Scene['frame'] = 'admin'): Scene =>
  ({ key, title: key, surface: 'admin', frame, view: 'HomeView', props: {} }) as Scene;
const commitAll = (message: string) => {
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', message);
};
const scenes = (...keys: string[]): Scenes =>
  ({ scenes: keys.map((key) => scene(key)), flows: [] }) as unknown as Scenes;

/** A finished comp snapshot of `keys`, in light and dark, at `commit`. */
function compSnapshot(commit: string, keys: string[], createdAt = '2026-12-01T10:00:00.000Z') {
  const folder = `prototype/snapshots/comp/${commit}`;
  for (const key of keys)
    for (const look of ['dawn', 'dawn.dark'])
      put(`${folder}/${key.replace('/', '-')}.${look}.png`, Buffer.from(`${key}:${look}`));
  put(
    `${folder}/report.json`,
    JSON.stringify({
      commit,
      createdAt,
      dirty: false,
      themes: ['dawn'],
      locales: ['en'],
      problems: [],
      scenes: keys.map((key) => ({
        key,
        title: `Screen ${key}`,
        surface: 'admin',
        frame: 'desktop',
        screenshots: Object.fromEntries(
          ['dawn', 'dawn.dark'].map((look) => [
            look,
            `${commit}/${key.replace('/', '-')}.${look}.png`,
          ]),
        ),
      })),
    }),
  );
}

beforeEach(() => {
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(tmpdir(), 'ape-comp-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'owner@example.test');
  git('config', 'user.name', 'Fixture');
  put('fixture.txt', 'fixture');
  git('add', '.');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('the snapshot keeps the comp apart', () => {
  it('leaves comp scenes out of a whole run, so they never count or change its fingerprint', () => {
    const run = runScenes(root, scenes('home', 'comp/home', 'list', 'comp/list'), undefined);
    expect(run.comp).toBe(false);
    expect(run.scenes.scenes.map((s) => s.key)).toEqual(['home', 'list']);
    // The inputs are read for the run's own scenes: a comp added beside them changes nothing.
    const fingerprint = (list: readonly Scene[]) =>
      inputsFingerprint(
        {
          fingerprints: new Map(list.map(({ key }) => [key, `fp:${key}`])),
          reuse: new Map(),
          same: async () => true,
          coversRequest: () => false,
          prepare: async () => {},
          runtime: () => undefined,
        },
        list,
        undefined,
        {},
      );
    const without = runScenes(root, scenes('home', 'list'), undefined).scenes.scenes;
    expect(fingerprint(run.scenes.scenes)).toBe(fingerprint(without));
  });

  it('runs the comp alone, in the first surface frame, and refuses a mixed selection', () => {
    const desktop = runScenes(root, scenes('home', 'comp/home', 'comp/list'), 'comp/*');
    expect(desktop.comp).toBe(true);
    expect(desktop.scenes.scenes.map((s) => [s.key, s.frame])).toEqual([
      ['comp/home', 'desktop'],
      ['comp/list', 'desktop'],
    ]);
    put('plan/structure.md', 'Surface: phone\n\n| Section |\n');
    const phone = runScenes(root, scenes('comp/home'), 'comp/home');
    expect(phone.scenes.scenes[0]?.frame).toBe('phone');
    expect(() => runScenes(root, scenes('home', 'comp/home'), ['home', 'comp/home'])).toThrow(
      /on its own/,
    );
    expect(runScenes(root, scenes('home', 'comp/home'), 'home').scenes.scenes).toHaveLength(1);
  });
});

describe('approve the look', () => {
  it('records a person approval of the newest comp and shows it approved', async () => {
    compSnapshot('abc1234', ['comp/a'], '2026-12-01T09:00:00.000Z');
    compSnapshot('def5678', ['comp/home', 'comp/list', 'comp/day']);
    commitAll('the comp');
    const comp = newestComp(root);
    expect(comp?.folder).toBe('prototype/snapshots/comp/def5678');
    const answer = await compApproval(root, comp?.fingerprint ?? '');
    expect(answer.status).toBe(201);
    // Saved as its own commit, holding the record alone.
    expect(git('log', '-1', '--format=%s')).toBe(COMP_SUBJECT);
    expect(git('show', '--name-only', '--format=', 'HEAD')).toBe(COMP_FILE);
    expect(git('status', '--porcelain')).toBe('');
    const record = readCompApproval(root);
    expect(record?.folder).toBe(comp?.folder);
    expect(record?.approval.signatures[0]).toMatchObject({
      by: 'owner@example.test',
      // The commit the person looked at, the one before the approval's own.
      commit: git('rev-parse', 'HEAD~1'),
      fingerprint: comp?.fingerprint,
    });
    expect(record?.approval.signatures[0]?.agent).toBeUndefined();
    expect(compApproved(record, comp)).toBe(true);
    const again = await compApproval(root, comp?.fingerprint ?? '');
    expect(again).toMatchObject({ status: 409, body: { error: 'This look is already approved.' } });
    // A redrawn comp is a new look to approve.
    compSnapshot('aaa9999', ['comp/home'], '2026-12-01T11:00:00.000Z');
    expect(compApproved(readCompApproval(root), newestComp(root))).toBe(false);
  });

  it('refuses an agent at every door, and a comp that changed since the page showed it', async () => {
    compSnapshot('def5678', ['comp/home']);
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    const agent = await compApproval(root, fingerprint, undefined, undefined, 'claude');
    expect(agent).toMatchObject({ status: 409, body: { error: /A person approves the look/ } });
    const commit = git('rev-parse', 'HEAD');
    expect(() =>
      approveComp(root, { by: 'x@example.test', commit, fingerprint, agent: 'a' }),
    ).toThrow(/A person approves/);
    expect(
      approvalSchema.safeParse({
        kind: 'comp',
        signatures: [
          { by: 'x@example.test', at: new Date().toISOString(), commit, fingerprint, agent: 'a' },
        ],
      }).success,
    ).toBe(false);
    const stale = await compApproval(root, 'comp:other');
    expect(stale).toMatchObject({ status: 409, body: { error: /changed/ } });
    expect(readCompApproval(root)).toBeUndefined();
  });
});

describe('the comp page reads', () => {
  it('pairs each screen with a reference from design/references.md, and serves only named pictures', async () => {
    compSnapshot('def5678', ['comp/home', 'comp/list']);
    put('refs/one.png', Buffer.from('ref'));
    put('design/references.md', '# References\n\n- `refs/one.png` calm lists\n- `refs/gone.png`\n');
    const reply = await compReply(root);
    expect(reply).toMatchObject({
      surface: 'desktop',
      width: 1440,
      approved: false,
      approval: null,
      // The missing picture keeps its place: screen 2 meets the placeholder, not a later picture.
      references: ['reference-0', null],
    });
    expect(reply.screens).toEqual([
      {
        key: 'comp/home',
        title: 'Screen comp/home',
        light: 'screen-0-light',
        dark: 'screen-0-dark',
      },
      {
        key: 'comp/list',
        title: 'Screen comp/list',
        light: 'screen-1-light',
        dark: 'screen-1-dark',
      },
    ]);
    const shot = await compPicture(root, 'screen-1-dark');
    expect(readFileSync(shot ?? '', 'utf8')).toBe('comp/list:dawn.dark');
    expect(readFileSync((await compPicture(root, 'reference-0')) ?? '', 'utf8')).toBe('ref');
    expect(await compPicture(root, 'reference-1')).toBeUndefined();
    expect(await compPicture(root, '../report.json')).toBeUndefined();
  });
});

it('serves each picture with the type its extension names', async () => {
  compSnapshot('def5678', ['comp/home']);
  for (const name of ['a.jpg', 'b.JPEG', 'c.webp', 'd.gif', 'e.avif']) put(`refs/${name}`, 'x');
  put(
    'design/references.md',
    ['a.jpg', 'b.JPEG', 'c.webp', 'd.gif', 'e.avif'].map((n) => `- \`refs/${n}\``).join('\n'),
  );
  const picture = prototypeCompRoutes(root)[1];
  const get = (name: string) =>
    picture?.handle({ params: { name } } as unknown as UiRequest) as Promise<{
      status: number;
      type?: string;
    }>;
  expect((await get('screen-0-light')).type).toBe('image/png');
  expect((await get('reference-0')).type).toBe('image/jpeg');
  expect((await get('reference-1')).type).toBe('image/jpeg');
  expect((await get('reference-2')).type).toBe('image/webp');
  expect((await get('reference-3')).type).toBe('image/gif');
  expect((await get('reference-4')).type).toBe('image/avif');
});

describe('only the approval save makes the look approved', () => {
  /** A schema-valid record for the newest comp, as an agent could compute and write it. */
  const forged = () => {
    const comp = newestComp(root);
    const signature = {
      by: 'owner@example.test',
      at: new Date().toISOString(),
      commit: git('rev-parse', 'HEAD'),
      fingerprint: comp?.fingerprint,
    };
    put(
      COMP_FILE,
      `${JSON.stringify({ folder: comp?.folder, approval: { kind: 'comp', signatures: [signature] } }, null, 2)}\n`,
    );
    return comp;
  };

  it('ignores a record written to disk, committed under another subject, or edited after', async () => {
    compSnapshot('def5678', ['comp/home']);
    commitAll('the comp');
    const comp = forged();
    expect(compApproved(readCompApproval(root), comp)).toBe(false);
    commitAll('prototype: something else');
    expect(compApproved(readCompApproval(root), comp)).toBe(false);
    rmSync(join(root, COMP_FILE));
    commitAll('drop the forged record');
    expect((await compApproval(root, comp?.fingerprint ?? '')).status).toBe(201);
    expect(compApproved(readCompApproval(root), comp)).toBe(true);
    put(COMP_FILE, readFileSync(join(root, COMP_FILE), 'utf8').replace('owner@', 'agent@'));
    expect(readCompApproval(root)).toBeUndefined();
  });

  it('keeps the record from the file tools, the coding commands and a merged branch', async () => {
    expect(COMP_FILE.startsWith(`${APPROVAL_PATH}/`)).toBe(true);
    expect(codingWriteDenied(COMP_FILE)).toBe(true);
    expect(codingWriteDenied(`apps/product/${COMP_FILE}`)).toBe(true);
    compSnapshot('def5678', ['comp/home']);
    commitAll('the comp');
    const old = git('rev-parse', 'HEAD');
    forged();
    commitAll('a branch brings an approval');
    const mergeGit = async (cwd: string, args: string[]) =>
      execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
    expect(await brokenRecords(mergeGit, root, old, 'C-001', true)).toBe(true);
  });
});

it('a host shows only reference pictures inside the product folder; the local studio shows all', async () => {
  compSnapshot('def5678', ['comp/home', 'comp/list']);
  const outside = mkdtempSync(join(tmpdir(), 'ape-comp-refs-'));
  try {
    writeFileSync(join(outside, 'far.png'), 'far');
    put('refs/near.png', 'near');
    put('design/references.md', `- \`${join(outside, 'far.png')}\`\n- \`refs/near.png\`\n`);
    expect((await compReply(root)).references).toEqual(['reference-0', 'reference-1']);
    expect((await compReply(root, true)).references).toEqual([null, 'reference-1']);
    expect(await compPicture(root, 'reference-0', true)).toBeUndefined();
    expect(readFileSync((await compPicture(root, 'reference-1', true)) ?? '', 'utf8')).toBe('near');
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

it('leaves the comp scenes out of the studio scene list', async () => {
  put(
    'prototype/scenes.ts',
    "export default { scenes: [{ key: 'comp/home', title: 'C', surface: 'app' }, { key: 'home', title: 'Home', surface: 'app' }] };",
  );
  expect(await prototypeSceneReader(root)()).toEqual({
    ok: true,
    scenes: [{ key: 'home', title: 'Home', surface: 'app' }],
  });
});
