// HC1: Approve the look under a host's approval authority, the hosted comp read, and comp pictures
// that never leave the product folder through a link. No network beyond 127.0.0.1, no live agent.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Approval } from '@buffcore/contracts/approvals';
import type { Viewer } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newestComp } from './commands/prototype/comp.ts';
import {
  COMP_FILE,
  COMP_SUBJECT,
  compGrantRecord,
  readCompApproval,
} from './commands/prototype/comp-record.ts';
import { type HostApproval, judge } from './commands/ui/approval-authority.ts';
import { brandApprovalRoute } from './commands/ui/approve.ts';
import { compApproval, compResolver } from './commands/ui/comp-approval.ts';
import { textAt } from './commands/ui/plan-files.ts';
import { readStructure } from './commands/ui/plan-structure.ts';
import { compPicture, compReply, prototypeCompRoutes } from './commands/ui/prototype-comp-route.ts';
import { readInside } from './commands/ui/real-file.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioVersions } from './commands/ui/studio-versions.ts';

let root: string;
const others: string[] = [];
const servers: Server[] = [];
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
const put = (base: string, name: string, text: string | Buffer) => {
  mkdirSync(join(base, name, '..'), { recursive: true });
  writeFileSync(join(base, name), text);
};
const commitAll = (message: string) => {
  git('add', '-A');
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', message);
};
/** A directory link: a junction on Windows (no privilege needed), a symlink elsewhere. */
const link = (target: string, path: string) => {
  mkdirSync(join(path, '..'), { recursive: true });
  symlinkSync(target, path, 'junction');
};
const outsideDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-hc1-out-'));
  others.push(dir);
  return dir;
};

/** A finished comp snapshot of `keys` at `commit`, written under `base` (the product by default). */
function compSnapshot(
  commit: string,
  keys: string[],
  base = join(root, 'prototype/snapshots/comp'),
) {
  for (const key of keys)
    for (const look of ['dawn', 'dawn.dark'])
      put(base, `${commit}/${key.replace('/', '-')}.${look}.png`, `${key}:${look}`);
  put(
    base,
    `${commit}/report.json`,
    JSON.stringify({
      commit,
      createdAt: '2026-12-01T10:00:00.000Z',
      dirty: false,
      themes: ['dawn'],
      locales: ['en'],
      problems: [],
      scenes: keys.map((key) => ({
        key,
        title: key,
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

const person: Viewer = {
  name: 'Host Person',
  email: 'host@example.test',
  role: 'owner',
  rights: ['approve:brand', 'approve:prototype', 'read:runs'],
};
/** The host grants what it was asked, signed by the viewer. */
const grants: HostApproval = async ({ artifact, viewer }) => ({
  allowed: true,
  approval: {
    kind: artifact.kind,
    signatures: [
      {
        by: viewer.email ?? viewer.name,
        at: new Date().toISOString(),
        commit: artifact.commit,
        fingerprint: artifact.fingerprint,
      },
    ],
  } as Approval,
});

async function hosted(approval: HostApproval) {
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: { cwd: root, all: () => ({}) } as unknown as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    signIn: async () => ({ viewer: person }),
    approval,
    routes: [brandApprovalRoute(root), ...prototypeCompRoutes(root)],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const base = `http://127.0.0.1:${port}`;
  return {
    approve: (fingerprint: string) =>
      fetch(`${base}/api/approve`, {
        method: 'POST',
        headers: { origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'comp', fingerprint }),
      }),
    read: async () =>
      (await (await fetch(`${base}/api/prototype/comp`, { headers: { origin: base } })).json()) as {
        approved: boolean;
        approval: Approval | null;
        approvalRefusal?: string;
      },
  };
}

beforeEach(() => {
  vi.stubEnv('LC_ALL', 'en');
  root = mkdtempSync(join(tmpdir(), 'ape-hc1-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'owner@example.test');
  git('config', 'user.name', 'Fixture');
  compSnapshot('def5678', ['comp/home', 'comp/list']);
  commitAll('the comp');
});
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
  for (const dir of [root, ...others.splice(0)]) rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('Approve the look under a host authority', () => {
  it('asks the host once for the comp, records its grant, then reads it approved after the host confirms', async () => {
    const authority = vi.fn(grants);
    const { approve, read } = await hosted(authority);
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    const head = git('rev-parse', 'HEAD');
    const first = await approve(fingerprint);
    expect(first.status).toBe(201);
    expect(authority).toHaveBeenCalledTimes(1);
    expect(authority.mock.calls[0]?.[0]).toMatchObject({
      action: 'approve',
      artifact: { kind: 'comp', version: null, commit: head, fingerprint },
    });
    expect(git('log', '-1', '--format=%s')).toBe(COMP_SUBJECT);
    expect(readCompApproval(root)?.approval.signatures[0]?.by).toBe('host@example.test');
    const reply = await read();
    expect(reply).toMatchObject({ approved: true, approval: { kind: 'comp' } });
    expect(authority).toHaveBeenCalledTimes(2);
    expect(authority.mock.calls[1]?.[0]).toMatchObject({
      action: 'check',
      artifact: { kind: 'comp', commit: head, fingerprint },
    });
  });

  it('a host refusal or an AI-signed grant leaves the look unapproved and writes nothing', async () => {
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    const refused = await hosted(async () => ({ allowed: false, code: 'not_owner' }));
    const response = await refused.approve(fingerprint);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'not_owner' });
    const ai: HostApproval = async (input) => {
      const answer = await grants(input);
      if (!answer.allowed || !answer.approval) throw new Error('fixture');
      const [signature] = answer.approval.signatures;
      if (signature) Object.assign(signature, { ai: { model: 'm', reason: 'r' } });
      return answer;
    };
    const aiAnswer = await (await hosted(ai)).approve(fingerprint);
    expect(await aiAnswer.json()).toMatchObject({ code: 'approval_authority_invalid' });
    expect(existsSync(join(root, COMP_FILE))).toBe(false);
    expect((await refused.read()).approved).toBe(false);
  });

  it('a host that never answers times out and the look stays unapproved', async () => {
    const { approve } = await hosted(() => new Promise(() => {}));
    const response = await approve(newestComp(root)?.fingerprint ?? '');
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'approval_authority_timeout' });
    expect(existsSync(join(root, COMP_FILE))).toBe(false);
  }, 15_000);

  it('an agent, an Autopilot turn or an AI approver never reaches the host for the look', async () => {
    const authority = vi.fn(grants);
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    for (const caller of [{ agent: 'claude' }, { ai: { model: 'm', reason: 'r' } }]) {
      const context = { approval: authority, viewer: person, ...caller };
      expect(
        (
          await compApproval(
            root,
            fingerprint,
            'host@example.test',
            undefined,
            undefined,
            undefined,
            context,
          )
        ).status,
      ).toBe(409);
      const answer = await judge(context, await compResolver(root, fingerprint), 'approve');
      expect(answer).toEqual({ allowed: false, code: 'approval_person_only' });
    }
    expect(authority).not.toHaveBeenCalled();
    expect(existsSync(join(root, COMP_FILE))).toBe(false);
  });

  it('a hosted read does not take a comp.json the host does not confirm', async () => {
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    // The record as the studio would write it, here without a host (a synced main could bring it).
    expect((await compApproval(root, fingerprint)).status).toBe(201);
    expect((await compReply(root)).approved).toBe(true);
    const viewer = person;
    const refusal = await compReply(root, true, {
      viewer,
      approval: async () => ({ allowed: false, code: 'never_granted' }),
    });
    expect(refusal).toMatchObject({ approved: false, approval: null });
    expect(refusal.approvalRefusal).toEqual(expect.any(String));
    const failing = await compReply(root, true, {
      viewer,
      approval: async () => {
        throw new Error('down');
      },
    });
    expect(failing).toMatchObject({ approved: false, approval: null });
    const nothing = await compReply(root, true, {
      viewer,
      approval: async () => ({ allowed: true, approval: null }),
    });
    expect(nothing).toMatchObject({ approved: false, approval: null });
  });
});

describe('comp pictures stay in the product folder', () => {
  it('refuses references and shots that link outside, and a folder; serves a link to a file inside', async () => {
    const out = outsideDir();
    writeFileSync(join(out, 'far.png'), 'far');
    put(root, 'pictures/near.png', 'near');
    mkdirSync(join(root, 'refs/folder.png'), { recursive: true });
    link(out, join(root, 'refs/out'));
    link(join(root, 'pictures'), join(root, 'refs/in'));
    put(
      root,
      'design/references.md',
      '- `refs/out/far.png`\n- `refs/in/near.png`\n- `refs/folder.png`\n',
    );
    for (const hostedRead of [true, false]) {
      expect(await compPicture(root, 'reference-0', hostedRead)).toBeUndefined();
      const near = await compPicture(root, 'reference-1', hostedRead);
      expect(String(near?.bytes)).toBe('near');
      expect(await compPicture(root, 'reference-2', hostedRead)).toBeUndefined();
    }
    expect(String((await compPicture(root, 'screen-0-light'))?.bytes)).toBe('comp/home:dawn');
    // A newer comp whose folder is a link outside: its report is read, its shots never served.
    compSnapshot('abc9999', ['comp/home'], out);
    put(
      out,
      'abc9999/report.json',
      readFileSync(join(out, 'abc9999/report.json'), 'utf8').replace(
        '2026-12-01T10',
        '2026-12-02T10',
      ),
    );
    link(join(out, 'abc9999'), join(root, 'prototype/snapshots/comp/abc9999'));
    expect(newestComp(root)?.folder).toBe('prototype/snapshots/comp/abc9999');
    expect(await compPicture(root, 'screen-0-light')).toBeUndefined();
    const picture = prototypeCompRoutes(root)[1];
    const answer = (await picture?.handle({ params: { name: 'screen-0-light' } } as never)) as {
      status: number;
    };
    expect(answer.status).toBe(404);
  });

  it('a comp shot folder that links elsewhere inside the product is not the comp folder', async () => {
    compSnapshot('abc9999', ['comp/home'], join(root, 'elsewhere'));
    put(
      root,
      'elsewhere/abc9999/report.json',
      readFileSync(join(root, 'elsewhere/abc9999/report.json'), 'utf8').replace(
        '2026-12-01T10',
        '2026-12-02T10',
      ),
    );
    link(join(root, 'elsewhere/abc9999'), join(root, 'prototype/snapshots/comp/abc9999'));
    expect(newestComp(root)?.folder).toBe('prototype/snapshots/comp/abc9999');
    expect(await compPicture(root, 'screen-0-light')).toBeUndefined();
  });

  it('plan files read through a link outside the product are not read', async () => {
    const out = outsideDir();
    put(out, 'DESIGN.md', 'outside words');
    link(out, join(root, 'design'));
    expect(await textAt(root, 'design/DESIGN.md')).toBeNull();
    rmSync(join(root, 'design'), { recursive: true, force: true });
    put(root, 'design/DESIGN.md', 'inside words');
    expect(await textAt(root, 'design/DESIGN.md')).toBe('inside words');
  });

  it('a hard link to a file outside is never read, as a picture or a plan file', async () => {
    const out = outsideDir();
    writeFileSync(join(out, 'secret.png'), 'SECRET');
    mkdirSync(join(root, 'refs'), { recursive: true });
    linkSync(join(out, 'secret.png'), join(root, 'refs/hard.png'));
    put(root, 'design/references.md', '- `refs/hard.png`\n');
    expect(await compPicture(root, 'reference-0', true)).toBeUndefined();
    expect(await compPicture(root, 'reference-0', false)).toBeUndefined();
    mkdirSync(join(root, 'plan'), { recursive: true });
    linkSync(join(out, 'secret.png'), join(root, 'plan/brief.md'));
    expect(await textAt(root, 'plan/brief.md')).toBeNull();
  });

  it('a folder swapped between the open and the checks is refused', async () => {
    const out = outsideDir();
    writeFileSync(join(out, 'secret.txt'), 'SECRET');
    put(root, 'inside/secret.txt', 'inside');
    // At the open, `d` leads out; before the checks it is put back to the inside folder.
    link(out, join(root, 'd'));
    const swapBack = () => {
      rmSync(join(root, 'd'), { recursive: true, force: true });
      renameSync(join(root, 'inside'), join(root, 'd'));
    };
    expect(await readInside(join(root, 'd/secret.txt'), [root], swapBack)).toBeUndefined();
    expect(readFileSync(join(out, 'secret.txt'), 'utf8')).toBe('SECRET');
    // Unswapped, the same file reads.
    expect(String((await readInside(join(root, 'd/secret.txt'), [root]))?.bytes)).toBe('inside');
  });

  it('plan/structure.md through a link out of the product is not read', async () => {
    const out = outsideDir();
    put(out, 'structure.md', 'Surface: phone\n\n| Section |\n');
    link(out, join(root, 'plan'));
    expect(await readStructure(root)).toBeNull();
  });
});

describe('a host grant is recorded only as a person approval would be', () => {
  const grant = (fingerprint: string): Approval => ({
    kind: 'comp',
    signatures: [
      {
        by: 'host@example.test',
        at: new Date().toISOString(),
        commit: git('rev-parse', 'HEAD'),
        fingerprint,
      },
    ],
  });

  it('refuses a look already approved and an empty comp', async () => {
    const fingerprint = newestComp(root)?.fingerprint ?? '';
    expect((await compApproval(root, fingerprint)).status).toBe(201);
    expect(() => compGrantRecord(root, grant(fingerprint), false)).toThrow('already approved');
    rmSync(join(root, 'prototype/snapshots/comp'), { recursive: true, force: true });
    compSnapshot('abc9999', []);
    const empty = newestComp(root);
    expect(empty?.report.scenes).toEqual([]);
    expect(() => compGrantRecord(root, grant(empty?.fingerprint ?? ''), false)).toThrow(
      'no screens',
    );
  });
});

it('a hosted studio shows a linked version record as a refused row, not a failed studio', () => {
  const out = outsideDir();
  writeFileSync(join(out, 'C-001.json'), JSON.stringify({ change: 'C-001', versions: [] }));
  put(root, 'prototype/versions/C-002.json', JSON.stringify({ change: 'C-002', versions: [] }));
  mkdirSync(join(root, 'prototype/versions'), { recursive: true });
  linkSync(join(out, 'C-001.json'), join(root, 'prototype/versions/C-001.json'));
  const rows = studioVersions(root, true);
  expect(rows.find((row) => row.change === 'C-001')).toMatchObject({
    versions: [],
    approvalRefusal: expect.stringContaining("can't be read"),
  });
  expect(rows.find((row) => row.change === 'C-002')).toEqual({ change: 'C-002', versions: [] });
});
