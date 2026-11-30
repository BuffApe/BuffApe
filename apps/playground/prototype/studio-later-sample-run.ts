// What the product's servers and agents say in the later moments, for Notes: the agents' own states,
// this computer's dev server and devices, the release, the releases, the servers, where people use
// it, and Setup. Invented for the drawing; nothing is a real machine or person.
import type {
  AgentAlert,
  DevicesSample,
  DevSample,
  ReleaseSample,
  ReleasesSample,
  ServerStatus,
  SetupSample,
  UsageSample,
} from '../admin/src/prototype/views.ts';

export const alerts: AgentAlert[] = [
  {
    kind: 'perm',
    agent: 'Codex',
    command: 'docker compose down -v',
    detail:
      'On C-005, in its worktree. It deletes the dev database’s data so the titles migration starts clean; the seed command brings the sample data back.',
  },
  {
    kind: 'limit',
    agent: 'Claude Code',
    at: '15:00',
    other: 'Codex',
    detail: '',
    paused: ['C-004’s final validation', 'C-006’s plan', 'The chat'],
  },
  { kind: 'signin', agent: 'Antigravity', detail: 'C-004’s tests wait.' },
  {
    kind: 'blocked',
    agent: 'Codex',
    detail:
      'The brief keeps a note to 2,000 characters; the plan says no limit. C-006 waits for one answer.',
    choices: ['Up to 2,000 characters', 'No limit'],
  },
];

export const dev: DevSample = {
  docker: 'stuck',
  hours: 3,
  scenarios: ['empty', 'busy', 'first'],
  scenario: 'busy',
  processes: [
    { name: 'API', how: 'Node', port: ':4300' },
    { name: 'Admin console', how: 'Vite', port: ':4301' },
    { name: 'Web app', how: 'Expo web', port: ':4302' },
    { name: 'Worker', how: 'Node', port: 'jobs' },
    { name: 'Postgres', how: 'Docker', port: ':4332', docker: true },
    { name: 'Redis', how: 'Docker', port: ':4379', docker: true },
    { name: 'Bucket', how: 'Docker', port: ':4390', docker: true },
  ],
};

export const devices: DevicesSample = {
  lan: 'http://192.0.2.24:4302',
  classes: [
    {
      id: 'mobile',
      rows: [
        { key: 'androidEmulator', found: 'Pixel 8 on Android 15', act: 'start' },
        { key: 'iphoneSim' },
        { key: 'ownPhone', act: 'buildLink' },
      ],
    },
    {
      id: 'tablet',
      rows: [
        { key: 'tabletEmulator', found: 'Pixel Tablet on Android 15', act: 'add' },
        { key: 'ipadSim' },
        { key: 'ownTablet', act: 'buildLink' },
      ],
    },
    {
      id: 'desktop',
      rows: [
        { key: 'thisBrowser', act: 'open' },
        { key: 'otherBrowsers', act: 'open' },
      ],
    },
  ],
};

export const release: ReleaseSample = {
  version: '1.0',
  milestone: 'M1 Write and keep',
  changes: 'C-001 to C-004',
  commit: 'a41d07e',
  journeys: 5,
  scenes: { match: 14, total: 14, change: 'C-003', v: 'v2', fingerprint: '4b19e0c2' },
  migrations: 7,
  staging: 'notes-staging',
  prod: 'notes-prod',
  at: 'notes.example',
};

export const releases: ReleasesSample = {
  live: '1.0.2',
  servers: [
    {
      name: 'This computer',
      host: 'ape dev',
      version: 'main',
      note: 'Every merge, on sample data',
      state: 'ok',
      here: true,
    },
    {
      name: 'Staging',
      host: 'notes-staging',
      version: '1.0.3-rc.1',
      note: 'Each release runs here first',
      state: 'ok',
    },
    {
      name: 'Production',
      host: 'notes-prod',
      version: '1.0.2',
      note: 'notes.example',
      state: 'ok',
    },
  ],
  ready: { v: '1.0.3', what: 'C-005 Suggested titles.' },
  stores: [
    { id: 'android', live: '1.0.2', next: '1.0.3' },
    { id: 'ios', live: '1.0.2', next: '1.0.3' },
  ],
  history: [
    {
      v: '1.0.2',
      day: '2026-10-23',
      what: 'C-012 and C-013, with the worker’s setting fixed',
      how: 'ok',
      now: true,
      fixed: ['The list crashes when a note has no text', '1.0.1 went back by itself'],
    },
    { v: '1.0.1', day: '2026-10-22', what: 'C-012 and C-013', how: 'back' },
    { v: '1.0', day: '2026-10-20', what: 'M1 Write and keep: C-001 to C-004', how: 'ok' },
  ],
};

const prod: ServerStatus = {
  id: 'prod',
  name: 'Production',
  host: 'notes-prod',
  at: 'notes.example',
  size: { cores: 2, ram: 4, disk: 80 },
  version: '1.0.2',
  numbers: [
    { key: 'cpu', n: '14%', sub: 'busiest', facts: { max: '41%' } },
    { key: 'memory', n: '2.1 of 4 GB', sub: 'steady' },
    { key: 'disk', n: '38%', sub: 'fullIn', facts: { months: 9 } },
    { key: 'database', n: '1.2 GB', sub: 'grows', facts: { mb: 40 } },
  ],
  processes: [
    { name: 'API', detail: { restarts: 0 } },
    { name: 'Worker', detail: { restarts: 0 } },
    { name: 'Web app', detail: { files: true } },
    { name: 'Postgres', detail: { size: '1.2 GB' } },
    { name: 'Redis', detail: { size: '48 MB' } },
  ],
  backups: { at: '2026-10-28T08:30:00Z', size: '1.4 GB', test: 'restored' },
  certDays: 61,
  updates: { reboot: 6 },
  needsReboot: true,
};

export const servers: ServerStatus[] = [
  prod,
  {
    id: 'staging',
    name: 'Staging',
    host: 'notes-staging',
    at: 'staging.notes.example',
    size: { cores: 1, ram: 2, disk: 40 },
    version: '1.0.3-rc.1',
    off: true,
    since: '2026-10-28T09:12:00Z',
    numbers: [
      { key: 'cpu', n: '3%', sub: 'quiet' },
      { key: 'memory', n: '1.1 of 2 GB', sub: 'steady' },
      { key: 'disk', n: '22%', sub: 'plenty' },
      { key: 'database', n: '84 MB', sub: 'sample' },
    ],
    processes: [],
    backups: { at: '2026-10-28T08:30:00Z', size: '90 MB', test: 'passed' },
    certDays: 61,
    updates: 'upToDate',
  },
];

export const usage: UsageSample = {
  visits: 2580,
  classes: [
    {
      id: 'mobile',
      share: 71,
      load: '1.4 s',
      systems: [
        ['iOS 18', 58],
        ['Android 15', 31],
        ['Android 14', 11],
      ],
    },
    {
      id: 'tablet',
      share: 9,
      load: '1.1 s',
      systems: [
        ['iPadOS 18', 64],
        ['Android 14', 36],
      ],
    },
    {
      id: 'desktop',
      share: 20,
      load: '0.8 s',
      systems: [
        ['Chrome', 58],
        ['Safari', 24],
        ['Edge', 14],
        ['Firefox', 4],
      ],
    },
  ],
  versions: [
    { v: '1.0.2', share: 68, crashFree: '99.7%', since: '2026-10-24' },
    {
      v: '1.0',
      share: 32,
      crashFree: '99.1%',
      since: '2026-10-20',
      issue: 'The emoji length error, on Android',
    },
  ],
  minimum: '1.0',
  stores: [
    { id: 'android', live: '1.0.2', next: '1.0.3' },
    { id: 'ios', live: '1.0.2', next: '1.0.3' },
  ],
};

export const setup: SetupSample = {
  host: 'notes-prod',
  file: '.env.production',
  testedDay: '2026-10-28',
  upgrade: { change: 'C-020', version: '0.8.0', waitsFor: 'Waitlist' },
  items: [
    {
      id: 'domain',
      state: 'ok',
      facts: { domain: 'notes.example', host: 'notes-prod', renews: '2027-01-12' },
    },
    {
      id: 'email',
      state: 'ok',
      facts: { sender: 'hello@notes.example', seconds: '4' },
    },
    { id: 'push', state: 'warn' },
    { id: 'apple', state: 'ok', facts: { account: 'Noor Haddad, individual' } },
    {
      id: 'google',
      state: 'wait',
      facts: { account: 'Noor Haddad, individual', since: '2026-10-26' },
    },
    { id: 'ai', state: 'fail', facts: { day: '2026-10-27' } },
  ],
};
