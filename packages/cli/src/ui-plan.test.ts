import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approvalSchema } from '@buffcore/contracts/approvals';
import { planFactsSchema, studioStateSchema } from '@buffcore/contracts/workbench';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import { brandFingerprint } from './commands/ui/brand-approval.ts';
import {
  changeStates,
  readBrief,
  readJourneys,
  readPlan,
  readRoadmap,
} from './commands/ui/plan-files.ts';
import type { Runner } from './commands/ui/runner.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';
import { writeBrand } from './test/brand-fixture.ts';

const folders: string[] = [];
const servers: Server[] = [];
const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-br28b-'));
  folders.push(root);
  git(root, 'init', '-b', 'main', '--quiet');
  git(root, 'config', 'user.email', 'person@example.test');
  git(root, 'config', 'user.name', 'Test person');
  git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'start');
  return root;
}
function put(root: string, path: string, text: string) {
  const file = join(root, path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}
function change(root: string, journey?: string) {
  put(
    root,
    'plan/changes/C-001-first.md',
    `---
id: C-001
title: First thing
milestone: First milestone
${journey ? `journey: ${JSON.stringify(journey)}\n` : ''}type: feature
touches:
  modules: [notes]
  screens: [home]
doneWhen: [pnpm verify]
---
The first thing.
`,
  );
}

afterEach(async () => {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  for (const root of folders.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'buffcore-br28b-')))
      throw new Error('unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
});

describe('the loop files', () => {
  it('keeps the optional change journey in the Studio plan facts', async () => {
    const root = fixture();
    change(root);
    expect(planFactsSchema.parse(await readPlan(root)).changes[0]?.journey).toBeUndefined();
    change(root, 'Checkout | renew');
    put(
      root,
      'plan/journeys.md',
      String.raw`| Journey | Actor | Surface |
| --- | --- | --- |
| Checkout \| renew | Customer | web |
`,
    );
    const plan = planFactsSchema.parse(await readPlan(root));
    expect(plan.changes[0]?.journey).toBe('Checkout | renew');
    expect(plan.journeys).toEqual([
      { role: 'Customer', where: 'web', names: ['Checkout | renew'] },
    ]);
    expect(
      new Set([...plan.journeys.flatMap(({ names }) => names), plan.changes[0]?.journey]).size,
    ).toBe(1);
  });

  it('U4 reads section Markdown as words and keeps wrapped list items together', async () => {
    const root = fixture();
    put(
      root,
      'plan/brief.md',
      `# Brief
## The idea
A **booking** app for __small teams__, using \`a calendar\` and [email](https://example.test).
It saves time.
## Who it is for
- **Owners and staff** who use a diary,
  a shared calendar, or calls.
- __Their customers__ on a phone,
often once.
## Must do
1. Book a service
   without an account.
2. Confirm by [email](https://example.test).
## Later
* Export a \`calendar\`
to another tool.
## Open questions
+ Which plan,
  and how long a trial?
+ Who can cancel?
## The shape
- The page at \`/b/<business>\`.
`,
    );
    expect((await readBrief(root))?.sections).toEqual({
      'The idea': 'A booking app for small teams, using a calendar and email. It saves time.',
      'Who it is for':
        '- Owners and staff who use a diary, a shared calendar, or calls.\n- Their customers on a phone, often once.',
      'Must do': '- Book a service without an account.\n- Confirm by email.',
      Later: '- Export a calendar to another tool.',
      'Open questions': '- Which plan, and how long a trial?\n- Who can cancel?',
      'The shape': '- The page at /b/<business>.',
    });
  });

  it('U4 carries steps from the filled template and the agent-written p086 table', async () => {
    const root = fixture();
    const template = readFileSync(
      new URL('../templates/product/plan/journeys.md', import.meta.url),
      'utf8',
    )
      .replace('<8:00, a customer calls>', '8:00, a customer calls')
      .replace('<member>', 'Member')
      .replace('<answer → follow up>', '**Answer** → __Check__ → `Follow up`');
    put(root, 'plan/journeys.md', template);
    expect(await readJourneys(root)).toEqual([
      {
        role: 'Member',
        where: '',
        names: ['8:00, a customer calls'],
        steps: { '8:00, a customer calls': ['Answer', 'Check', 'Follow up'] },
      },
    ]);
    put(
      root,
      'plan/journeys.md',
      `## Core paths
| # | Journey | Actor | Base state | Steps | Branches and failures | End state |
|---|---|---|---|---|---|---|
| J1 | Book a service | Customer | first visit | open link → pick service → pick staff or anyone → pick a day and free time → enter name, email, phone → confirm | no free time that week (next free day offered); slot taken meanwhile (say so, show nearby times); invalid email | booking confirmed, email sent |
| J2 | Cancel my booking | Customer | has a booking | open email link → see booking → cancel → confirm | too late to cancel free (show the business phone); already cancelled | booking cancelled, slot free again |
`,
    );
    expect(await readJourneys(root)).toEqual([
      {
        role: 'Customer',
        where: '',
        names: ['Book a service', 'Cancel my booking'],
        details: [
          {
            name: 'Book a service',
            base: 'first visit',
            branches: [
              'no free time that week (next free day offered); slot taken meanwhile (say so, show nearby times); invalid email',
            ],
            end: 'booking confirmed, email sent',
          },
          {
            name: 'Cancel my booking',
            base: 'has a booking',
            branches: ['too late to cancel free (show the business phone); already cancelled'],
            end: 'booking cancelled, slot free again',
          },
        ],
        steps: {
          'Book a service': [
            'open link',
            'pick service',
            'pick staff or anyone',
            'pick a day and free time',
            'enter name, email, phone',
            'confirm',
          ],
          'Cancel my booking': ['open email link', 'see booking', 'cancel', 'confirm'],
        },
      },
    ]);
  });

  it.each([
    [
      'export const theme = extendTheme(themes.soft, { key: "product", label: "Product" });',
      'soft',
    ],
    ['export const theme = themes.neutral;', 'neutral'],
    ['// themes.neutral\nexport const theme = themes.soft;', 'soft'],
    ['/* themes.soft */ export const theme = themes.neutral;', 'neutral'],
    ["export const theme = themes['soft'];", 'soft'],
    ['export const theme = themes?.soft;', 'soft'],
    ["const docs = 'https://example.invalid//x'; export const theme = themes.soft;", 'soft'],
    ['export const theme = themes.dark;', undefined],
    ['const unrelated = themes.soft; export const theme = themes.neutral;', 'neutral'],
  ])('reads the resolved theme metadata: %s', async (source, theme) => {
    const root = fixture();
    writeBrand(root);
    put(
      root,
      'design/theme.ts',
      `import { themes, extendTheme } from '${import.meta.resolve('@buffcore/tokens')}';\n${source}`,
    );
    expect((await readPlan(root)).theme).toBe(theme);
    const call = await api(root);
    const studio = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(studio.plan?.theme).toBe(theme);
  });

  it.each([
    [
      '## Voice, tone and character\n\nWarm and **earthy**.\nLike a friend.\n\n## Color\nTerracotta.',
      'Warm and earthy. Like a friend.',
    ],
    ['## Voz\r\n\r\nClara y cercana.\r\n\r\n## Color\r\nTerracota.', 'Clara y cercana.'],
    ['## Voice\n<!-- No answer yet. -->\n\n## Color\nTerracotta.', undefined],
    ['## Direction\nA competent colleague.', undefined],
  ])('FU30 reads only the product Voice section (%s)', async (design, voice) => {
    const root = fixture();
    put(root, 'design/DESIGN.md', design as string);
    expect((await readPlan(root)).themeVoice).toBe(voice);
    const call = await api(root);
    const studio = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(studio.plan?.themeVoice).toBe(voice);
  });

  it.each([
    ['## Direction\n\nWarm and **human**\n\n## Voice\n\nWarm and earthy.', 'Warm and human'],
    ['## Dirección\r\n\r\nCálida y humana\r\n\r\n## Voz\r\nCercana.', 'Cálida y humana'],
    ['## Direction\n<!-- No answer yet. -->\n\n## Voice\nPlain.', undefined],
    ['## Voice\nPlain.', undefined],
  ])(
    'FU51 carries only the DESIGN.md direction through studio state (%s)',
    async (design, direction) => {
      const root = fixture();
      put(root, 'design/DESIGN.md', design as string);
      expect(await readPlan(root)).toMatchObject(direction ? { themeDirection: direction } : {});
      const call = await api(root);
      const studio = studioStateSchema.parse(await (await call('/api/studio')).json());
      expect(studio.plan).toEqual(
        expect.objectContaining(direction ? { themeDirection: direction } : {}),
      );
      expect(Object.hasOwn(studio.plan ?? {}, 'themeDirection')).toBe(direction !== undefined);
    },
  );

  it('FU30 leaves a missing DESIGN.md voice absent', async () => {
    expect((await readPlan(fixture())).themeVoice).toBeUndefined();
  });

  it.each([
    ['Warm and human\n\nGenerous space, soft surfaces, a human hand.', 'Warm and human'],
    ['**Warm and human**\n\nGenerous space and soft surfaces.', 'Warm and human'],
    ['- **Warm and human**\n\nGenerous space and soft surfaces.', 'Warm and human'],
    ['Warm and human.\n\nGenerous space and soft surfaces.', undefined],
    ['A warm and human direction with generous space and soft surfaces', undefined],
    ['A calm product\nwith generous space and soft surfaces.', undefined],
    ['We sound like a thoughtful host.\n\nWarm and human', undefined],
  ])('FU51 extracts only a standalone short direction name (%s)', async (body, direction) => {
    const root = fixture();
    put(root, 'design/DESIGN.md', `## Direction\n\n${body}\n\n## Voice\nPlain and kind.`);
    const plan = await readPlan(root);
    expect(plan.themeDirection).toBe(direction);
    expect(plan.themeVoice).toBe('Plain and kind.');
  });

  it('FU51 extracts a Spanish name before its descriptive paragraph', async () => {
    const root = fixture();
    put(
      root,
      'design/DESIGN.md',
      '## Dirección\r\n\r\n- **Cálido y humano**\r\n\r\nEspacios generosos y superficies suaves.\r\n\r\n## Voz\r\nCercana.',
    );
    const call = await api(root);
    const studio = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(studio.plan?.themeDirection).toBe('Cálido y humano');
    expect(studio.plan?.themeVoice).toBe('Cercana.');
  });

  it.each([
    ['product template', '../templates/product/design/DESIGN.md'],
    [
      'skill direction',
      '../../../.claude/skills/ape-design-system/references/directions/warm-human.md',
    ],
    ['playground', '../../../apps/playground/design/DESIGN.md'],
  ])('FU51 leaves prose-only %s Direction sections unnamed', async (_label, file) => {
    const root = fixture();
    put(root, 'design/DESIGN.md', readFileSync(new URL(file, import.meta.url), 'utf8'));
    const plan = await readPlan(root);
    expect(plan).not.toHaveProperty('themeDirection');
    expect(plan.themeVoice).toBeTruthy();
  });

  it.each(['export const theme = custom;', 'export const theme = themes[key];'])(
    'leaves an unreadable starter reference unknown: %s',
    async (source) => {
      const root = fixture();
      put(root, 'design/theme.ts', source);
      expect((await readPlan(root)).theme).toBeUndefined();
    },
  );

  it('reads the actual template brief as entirely unanswered, including its new headings', async () => {
    const root = fixture();
    const template = readFileSync(
      new URL('../templates/product/plan/brief.md', import.meta.url),
      'utf8',
    );
    expect(template).toMatch(/what they already use\. What does it replace in their day\?/i);
    expect(template).toMatch(
      /replace each listed tool or workflow unless the owner\s+writes "keep using it" beside it\./,
    );
    expect(template).toContain('<Owner confirmation:');
    put(root, 'plan/brief.md', template);
    const brief = await readBrief(root);
    expect(brief?.kind).toBeUndefined();
    expect(Object.values(brief?.sections ?? {})).toEqual(Array(13).fill(''));
    expect(brief?.sections).toHaveProperty('Read-back', '');
    expect(brief?.sections).toHaveProperty('B2B or B2C', '');
    expect(brief?.sections).toHaveProperty('How it earns', '');
    expect(brief?.sections).toHaveProperty('Must do', '');
    expect(brief?.sections).toHaveProperty('Later', '');
  });

  it('handles absent files and ignores the template roadmap and journey examples', async () => {
    const root = fixture();
    expect(await readPlan(root)).toEqual({
      brief: null,
      milestones: [],
      changes: [],
      journeys: [],
      notThis: null,
      brand: null,
    });
    for (const name of ['roadmap', 'journeys'])
      put(
        root,
        `plan/${name}.md`,
        readFileSync(new URL(`../templates/product/plan/${name}.md`, import.meta.url), 'utf8'),
      );
    expect(await readRoadmap(root)).toEqual([]);
    expect(await readJourneys(root)).toEqual([]);
  });

  it('reads milestone change ids, answered brief fields and journeys grouped by actor and surface', async () => {
    const root = fixture();
    put(
      root,
      'plan/brief.md',
      '# Brief\n## The idea\nA real idea.\n## B2B or B2C\nB2B\n## How it earns\n- <Ask the owner>\n',
    );
    expect(await readBrief(root)).toEqual({
      sections: { 'The idea': 'A real idea.', 'B2B or B2C': 'B2B', 'How it earns': '' },
      parts: [
        { heading: 'The idea', summary: [], text: 'A real idea.' },
        { heading: 'B2B or B2C', summary: [], text: 'B2B' },
      ],
      kind: 'b2b',
    });
    put(
      root,
      'plan/roadmap.md',
      '# Roadmap\n## First milestone\n- C-001 First thing\n- C-002 Second thing\n## Later milestone\n- C-003 Third thing',
    );
    expect(await readRoadmap(root)).toEqual([
      { name: 'First milestone', changes: ['C-001', 'C-002'] },
      { name: 'Later milestone', changes: ['C-003'] },
    ]);
    put(
      root,
      'plan/journeys.md',
      '| # | Journey | Actor | Where |\n|---|---|---|---|\n| J1 | **Write** | member | app |\n| J2 | Read | member | app |\n| J3 | Review | owner | console |\n',
    );
    expect(await readJourneys(root)).toEqual([
      { role: 'member', where: 'app', names: ['Write', 'Read'] },
      { role: 'owner', where: 'console', names: ['Review'] },
    ]);
  });

  it('carries noScreens into the plan facts only when the header says true', async () => {
    const root = fixture();
    const header = (id: string, extra: string) =>
      `---
id: ${id}
title: T
milestone: First milestone
type: extension
touches: {}
${extra}doneWhen: [pnpm verify]
---
Words.
`;
    put(root, 'plan/changes/C-001-first.md', header('C-001', 'noScreens: true\n'));
    put(root, 'plan/changes/C-002-second.md', header('C-002', ''));
    const facts = async () => changeStates(root, (await readChanges(root)).changes);
    // Unsaved: the working tree says so, main does not, so the studio does not either.
    expect((await facts())[0]).not.toHaveProperty('noScreens');
    git(root, 'add', '.');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '-m', 'plan');
    const states = await facts();
    expect(states[0]).toMatchObject({ id: 'C-001', noScreens: true });
    expect(states[1]).not.toHaveProperty('noScreens');
  });

  it('derives planned, started and merged from git, and flattens change touches', async () => {
    const root = fixture();
    change(root);
    const { changes } = await readChanges(root);
    expect((await changeStates(root, changes))[0]).toMatchObject({
      state: 'planned',
      touches: ['notes', 'home'],
      dependsOn: [],
    });
    git(root, 'checkout', '-b', 'change/C-001-first');
    git(root, 'checkout', 'main');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'save approval');
    expect((await changeStates(root, changes))[0]?.state).toBe('started');
    git(root, 'checkout', 'change/C-001-first');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'work');
    expect((await changeStates(root, changes))[0]?.state).toBe('started');
    git(root, 'checkout', 'main');
    git(
      root,
      '-c',
      'commit.gpgsign=false',
      'merge',
      '--no-ff',
      '-m',
      'merge change',
      'change/C-001-first',
    );
    expect((await changeStates(root, changes))[0]?.state).toBe('merged');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'next work');
    expect((await changeStates(root, changes))[0]?.state).toBe('merged');
  });

  it('keeps a fresh branch at the main tip started before it has any commits', async () => {
    const root = fixture();
    change(root);
    git(root, 'branch', 'change/C-001-first');
    expect((await changeStates(root, (await readChanges(root)).changes))[0]?.state).toBe('started');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'save approval');
    expect((await changeStates(root, (await readChanges(root)).changes))[0]?.state).toBe('started');
  });

  it('keeps a hand fast-forward started even after main advances again', async () => {
    const root = fixture();
    change(root);
    git(root, 'checkout', '-b', 'change/C-001-first');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'work');
    git(root, 'checkout', 'main');
    git(root, 'merge', '--ff-only', 'change/C-001-first');
    const { changes } = await readChanges(root);
    expect((await changeStates(root, changes))[0]?.state).toBe('started');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'next work');
    expect((await changeStates(root, changes))[0]?.state).toBe('started');
  });

  it('keeps changes planned when Git cannot read the repository', async () => {
    const root = mkdtempSync(join(tmpdir(), 'buffcore-br28b-'));
    folders.push(root);
    change(root);
    expect((await changeStates(root, (await readChanges(root)).changes))[0]?.state).toBe('planned');
  });

  it('still sees a started branch before main exists', async () => {
    const root = fixture();
    change(root);
    git(root, 'branch', '-m', 'change/C-001-first');
    expect((await changeStates(root, (await readChanges(root)).changes))[0]?.state).toBe('started');
  });
});

async function api(root: string) {
  const options = {
    product: 'Test',
    stack: new Stack(root, {
      app: 'http://localhost:8002',
      admin: 'http://localhost:8001',
      api: 'http://localhost:8000',
    }),
    runner: { all: () => ({}) } as Runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
  };
  const state = studioState(root, options, async () => []);
  const server = createUiServer({
    ...options,
    token: 'person',
    script: async () => '',
    routes: studioRoutes(root, state),
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  return (path: string, body?: unknown, token: string | null = 'person') =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: token ? { 'x-ape-token': token } : {},
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
}

describe('partial studio polls', () => {
  it.each(['{ broken json', '{}', '{"kind":"brand","signatures":[]}'])(
    'serves the remaining facts when the approval is malformed: %s',
    async (text) => {
      const root = fixture();
      change(root);
      put(root, 'plan/brief.md', '## The idea\nStill readable');
      put(root, 'design/approval.json', text);
      const call = await api(root);
      const response = await call('/api/studio');
      expect(response.status).toBe(200);
      const studio = studioStateSchema.parse(await response.json());
      expect(studio.plan?.brand).toBeNull();
      expect(studio.plan?.brief?.sections['The idea']).toBe('Still readable');
      expect(studio.plan?.changes[0]?.id).toBe('C-001');
    },
  );

  it.each(['plan/brief.md', 'plan/roadmap.md', 'plan/journeys.md', 'design/approval.json'])(
    'serves the remaining facts when %s cannot be read as a file',
    async (path) => {
      const root = fixture();
      change(root);
      mkdirSync(join(root, path), { recursive: true });
      const call = await api(root);
      const response = await call('/api/studio');
      expect(response.status).toBe(200);
      expect(studioStateSchema.parse(await response.json()).plan).toEqual({
        brief: null,
        milestones: [],
        journeys: [],
        notThis: null,
        brand: null,
        changes: [expect.objectContaining({ id: 'C-001', state: 'planned' })],
        unsaved: ['plan/changes/C-001-first.md'],
      });
    },
  );

  it('keeps readable changes when another change file is unreadable', async () => {
    const root = fixture();
    change(root);
    mkdirSync(join(root, 'plan/changes/C-002-unreadable.md'));
    const call = await api(root);
    const response = await call('/api/studio');
    expect(response.status).toBe(200);
    expect(studioStateSchema.parse(await response.json()).plan?.changes).toEqual([
      expect.objectContaining({ id: 'C-001' }),
    ]);
  });
});

const brandBody = async (root: string, direction: 'soft' | 'neutral' = 'soft') => ({
  kind: 'brand',
  direction,
  fingerprint: await brandFingerprint(root, direction),
});

describe('the person approves the brand', () => {
  it('keeps a partial brand out of studio polls and records each timely signature at HEAD', async () => {
    const root = fixture();
    writeBrand(root, 'soft');
    put(
      root,
      'plan/approvals.md',
      '---\nbrand: {kind: two, of: [person@example.test, other@example.test]}\n---\n',
    );
    git(root, 'add', '.');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'main policy');
    git(root, 'checkout', '-qb', 'change/brand-weakened');
    put(root, 'plan/approvals.md', '---\nbrand: null\n---\n');
    git(root, 'add', '.');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'branch policy');
    const firstHead = git(root, 'rev-parse', 'HEAD');
    const call = await api(root);
    const body = await brandBody(root);
    expect((await call('/api/approve', body)).status).toBe(201);
    const first = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(first.plan?.brand).toBeNull();
    expect(first.plan?.brandChanged).toBeUndefined();
    expect((await readPlan(root)).brand).toBeNull();
    const partial = JSON.parse(readFileSync(join(root, 'design/approval.json'), 'utf8'));
    expect(partial.rule.kind).toBe('two');
    git(root, 'add', '.');
    git(root, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'reviewed');
    const secondHead = git(root, 'rev-parse', 'HEAD');
    git(root, 'config', 'user.email', 'other@example.test');
    expect((await call('/api/approve', body)).status).toBe(201);
    const last = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(last.plan?.brand?.signatures.map((s) => s.commit)).toEqual([firstHead, secondHead]);
  });

  it('requires the token, validates the body, signs once, and rereads the files on polling', async () => {
    const root = fixture();
    writeBrand(root, 'soft');
    const call = await api(root);
    const body = await brandBody(root);
    expect((await call('/api/approve', body, null)).status).toBe(403);
    expect((await call('/api/approve', body, 'wrong')).status).toBe(403);
    expect((await call('/api/approve', { kind: 'brand', direction: 'soft' })).status).toBe(400);
    expect((await call('/api/approve', { kind: 'release', direction: 'soft' })).status).toBe(400);
    expect((await call('/api/approve', { kind: 'brand', direction: ' ' })).status).toBe(400);
    const approved = await call('/api/approve', body);
    expect(approved.status).toBe(201);
    const record = approvalSchema.parse(
      JSON.parse(readFileSync(join(root, 'design/approval.json'), 'utf8')),
    );
    expect(record).toEqual(await approved.json());
    expect(record.kind).toBe('brand');
    expect(record.signatures[0]).toEqual({
      by: 'person@example.test',
      at: expect.any(String),
      commit: git(root, 'rev-parse', 'HEAD'),
      fingerprint: await brandFingerprint(root, 'soft'),
    });
    expect((await call('/api/approve', { ...body, direction: 'neutral' })).status).toBe(409);
    expect((await readPlan(root)).brand).toEqual(record);
    put(root, 'plan/brief.md', '## The idea\nSaved from the agent');
    change(root);
    const studio = studioStateSchema.parse(await (await call('/api/studio')).json());
    expect(studio.plan?.brand).toEqual(record);
    expect(studio.plan?.brief?.sections['The idea']).toBe('Saved from the agent');
    expect(studio.plan?.changes[0]?.title).toBe('First thing');
    put(root, 'plan/brief.md', '## The idea\nEdited by the person');
    expect(
      studioStateSchema.parse(await (await call('/api/studio')).json()).plan?.brief?.sections[
        'The idea'
      ],
    ).toBe('Edited by the person');
  });

  it('allows only one simultaneous approval and preserves its bytes', async () => {
    const root = fixture();
    writeBrand(root, 'soft');
    const call = await api(root);
    const responses = await Promise.all(
      (['soft', 'neutral'] as const).map(async (direction) =>
        call('/api/approve', await brandBody(root, direction)),
      ),
    );
    expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
    const before = readFileSync(join(root, 'design/approval.json'), 'utf8');
    expect(
      (await call('/api/approve', { kind: 'brand', direction: 'soft', fingerprint: 'unused' }))
        .status,
    ).toBe(409);
    expect(readFileSync(join(root, 'design/approval.json'), 'utf8')).toBe(before);
  });

  it('needs the git identity and an actual commit', async () => {
    const root = fixture();
    git(root, 'config', 'user.email', '');
    const call = await api(root);
    expect(
      (await call('/api/approve', { kind: 'brand', direction: 'soft', fingerprint: 'unused' }))
        .status,
    ).toBe(400);
    expect((await readPlan(root)).brand).toBeNull();
    git(root, 'config', 'user.email', 'person@example.test');
    git(root, 'symbolic-ref', 'HEAD', 'refs/heads/unborn');
    const response = await call('/api/approve', {
      kind: 'brand',
      direction: 'soft',
      fingerprint: 'unused',
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'Commit first, then approve the brand.' });
    expect((await readPlan(root)).brand).toBeNull();
  });

  it('refuses arbitrary directions before creating any approval', async () => {
    const root = fixture();
    const call = await api(root);
    for (const direction of ['unknown', '__proto__', 'soft:injected', '<script>text</script>']) {
      expect(
        (await call('/api/approve', { kind: 'brand', direction, fingerprint: 'unused' })).status,
      ).toBe(400);
      expect((await readPlan(root)).brand).toBeNull();
    }
  });

  it('fingerprints the product theme tokens, changing when a token changes', async () => {
    const firstRoot = fixture();
    writeBrand(firstRoot, 'soft');
    const first = await api(firstRoot);
    const before = await (await first('/api/approve', await brandBody(firstRoot))).json();
    const custom = structuredClone(themes.soft);
    custom.color.light['brand-solid'] = '#123456';
    const secondRoot = fixture();
    writeBrand(secondRoot, 'soft', custom);
    const second = await api(secondRoot);
    const response = await second('/api/approve', await brandBody(secondRoot));
    expect(response.status).toBe(201);
    const after = approvalSchema.parse(await response.json());
    expect(after.signatures[0]?.fingerprint).toBe(await brandFingerprint(secondRoot, 'soft'));
    expect(after.signatures[0]?.fingerprint).toMatch(/^soft:[a-f0-9]{64}$/);
    expect(after.signatures[0]?.fingerprint).not.toBe(before.signatures[0].fingerprint);
    expect((await readPlan(firstRoot)).brand).toEqual(before);
  });
});

it('U13 serves each change file, its optional steps and its header doneWhen checks', async () => {
  const root = fixture();
  change(root);
  const path = 'plan/changes/C-001-first.md';
  put(
    root,
    path,
    readFileSync(join(root, path), 'utf8') +
      `
## Steps
1. **Open** the form
   on a phone.
2. Save the result
## Notes
- This is not a step
`,
  );
  const facts = await readPlan(root);
  expect(facts.changes[0]).toMatchObject({
    file: path,
    steps: ['Open the form on a phone.', 'Save the result'],
    done: ['pnpm verify'],
  });
  put(root, path, readFileSync(join(root, path), 'utf8').replace('## Steps', '## Scope'));
  expect((await readPlan(root)).changes[0]).not.toHaveProperty('steps');
  put(
    root,
    path,
    readFileSync(join(root, path), 'utf8')
      .replace('## Scope', '## Steps')
      .replace(/1\.[\s\S]*?## Notes/, 'No readable list.\n## Notes'),
  );
  expect((await readPlan(root)).changes[0]).not.toHaveProperty('steps');
});

describe('not-this facts', () => {
  it('carries the lines of plan/not-this.md, and null without the file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'buffcore-br28b-'));
    folders.push(root);
    const call = await api(root);
    const read = async () =>
      studioStateSchema.parse(await (await call('/api/studio')).json()).plan?.notThis;
    expect(await read()).toBeNull();
    put(root, 'plan/not-this.md', '# Not this project\n<!-- - Example -->\n- No advertising\n');
    expect((await readPlan(root)).notThis).toEqual(['No advertising']);
    expect(await read()).toEqual(['No advertising']);
  });
});
