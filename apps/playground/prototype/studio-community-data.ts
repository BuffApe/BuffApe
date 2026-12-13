// Draft C1's sample data: every value a community-loop scene shows that is not a catalog word. All
// of it is made up; the release lines stand for the package's `highlights` field (contract 6), in
// English as the package carries them, and the events come from contract 7's list.
import type { LoopSample } from '../admin/src/prototype/views.ts';
import type { Release } from './studio-community-news.tsx';
import { studioSample } from './studio-sample.ts';

export type CommunityMoment =
  | 'top-chip'
  | 'top-security'
  | 'top-dot'
  | 'news-one'
  | 'news-many'
  | 'news-steps'
  | 'news-security'
  | 'news-now'
  | 'heart-both'
  | 'heart-star'
  | 'heart-letter'
  | 'heart-email'
  | 'usage-ask'
  | 'usage-data'
  | 'report-picture'
  | 'report-paste'
  | 'report-details'
  | 'report-turn'
  | 'report-offline'
  | 'report-thanks'
  | 'error-stuck'
  | 'home-security';

export interface UsageEvent {
  name: string;
  /** The properties as the log shows them, `key=value` apart by spaces. */
  props: string;
  at?: string;
  sent?: boolean;
}

export interface StudioCommunityProps {
  moment: CommunityMoment;
  phone: boolean;
  /** The studio around the pieces: the sample product, its agents and roles. */
  studio: Pick<LoopSample, 'product' | 'agents' | 'roles'>;
  /** The public name, read from the package that ships the studio (owner question 1). */
  name: string;
  current: string;
  latest: string;
  releases: Release[];
  /** The features whose upgrade notes need steps, by their names in the product. */
  steps: string[];
  email: string;
  agent: string;
  /** The Agents page behind the pieces shows this artifact path. */
  files: readonly string[];
  events: UsageEvent[];
  report: {
    what: string;
    expected: string;
    details: { id: string; value: string }[];
    turn: { asked: string; answered: string };
    number: string;
    stuck: string;
  };
}

const line = (kind: Release['lines'][number]['kind'], text: string) => ({ kind, text });

const releases: Release[] = [
  {
    version: '0.8.53',
    lines: [
      line('new', 'Content pages: write a page in blocks and publish it on a schedule.'),
      line('better', 'The preview opens about twice as fast (measured on the sample app).'),
      line('fixed', 'A stuck agent turn can be cleared without restarting the studio.'),
    ],
  },
  {
    version: '0.8.52',
    lines: [
      line('new', 'Four new extensions: forms, bookings, reviews and a help center.'),
      line('better', 'Checks say which file to fix first.'),
    ],
  },
  {
    version: '0.8.51',
    lines: [
      line('new', 'A language picker for the people who use your app.'),
      line('fixed', 'Dark mode no longer flashes light when a page opens.'),
    ],
  },
  {
    version: '0.8.50',
    lines: [
      line('new', 'Your agent can draft a plan before it builds.'),
      line('better', 'Clearer words when a deploy waits for you.'),
    ],
  },
  { version: '0.8.49', lines: [line('new', 'Invite a reviewer who can only comment.')] },
  {
    version: '0.8.48',
    lines: [
      line('new', 'Phone apps start from the same project.'),
      line('better', 'Smaller downloads for the admin.'),
    ],
  },
];

const security: Release = {
  version: '0.8.53',
  lines: [
    line('security', 'Sign-in links now expire after one use. Upgrade soon.'),
    line('fixed', 'A stuck agent turn can be cleared without restarting the studio.'),
  ],
};

const kv = (props: Record<string, string>) =>
  Object.entries(props)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');

const events: UsageEvent[] = [
  {
    name: 'studio_opened',
    props: kv({
      surface: 'studio',
      version: '0.8.47',
      system: 'windows',
      node: '22',
      level: 'guide',
    }),
  },
  { name: 'agent_connected', props: kv({ surface: 'studio', agent: 'claude-code', ok: 'true' }) },
  { name: 'loop_step_done', props: kv({ surface: 'studio', step: 'prototype' }) },
  {
    name: 'preview_started',
    props: kv({ surface: 'studio', ok: 'true', seconds: '10-30', target: 'web' }),
  },
  { name: 'check_finished', props: kv({ surface: 'terminal', kind: 'tests', ok: 'false' }) },
  { name: 'error_shown', props: kv({ surface: 'studio', area: 'agent', code: 'turn_stuck' }) },
];

const times = ['09:12', '09:14', '09:20', '09:31', '09:40', '09:41'];

/** Every sample value travels in the scene's props. */
export function communityData(moment: CommunityMoment, phone: boolean): StudioCommunityProps {
  const securityMoment = moment === 'news-security' || moment === 'home-security';
  return {
    moment,
    phone,
    studio: {
      product: studioSample.product,
      agents: studioSample.agents,
      roles: studioSample.roles,
    },
    name: 'Example Studio',
    current: moment === 'news-one' ? '0.8.52' : '0.8.47',
    latest: '0.8.53',
    releases:
      moment === 'news-one' || moment === 'news-now'
        ? releases.slice(0, 1)
        : securityMoment
          ? [security, ...releases.slice(1)]
          : releases,
    steps: moment === 'news-steps' ? ['ai', 'payments'] : [],
    email: 'sam.rivera@example.com',
    agent: 'Claude Code',
    files: ['plan/agents.md'],
    events: events.map((event, i) => ({
      ...event,
      at: `2026-12-12T${times[i]}:00Z`,
      sent: i < 4,
    })),
    report: {
      what: 'The preview stayed blank after I added the bookings extension.',
      expected: 'The preview to show the bookings page.',
      details: [
        { id: 'version', value: '0.8.47 · latest channel' },
        { id: 'system', value: 'Windows 11 · x64 · Node 22.11' },
        { id: 'browser', value: 'Chrome 142 · 1440×900 · en' },
        { id: 'studio', value: 'Prototype · Guide' },
        { id: 'agent', value: 'Claude Code 2.4 · signed in' },
        { id: 'extensions', value: 'bookings 0.3.1, forms 0.2.0' },
        { id: 'servers', value: 'app, admin, api running · database answers' },
        { id: 'errors', value: '2 errors · preview_timeout at @buffcore/cli/preview' },
        { id: 'log', value: '50 lines from ~/<product>/.ape/server.log' },
      ],
      turn: {
        asked: 'Add the bookings extension and show it on the home page.',
        answered:
          'I added the bookings extension and a link on the home page. The preview did not reload; try opening it again.',
      },
      number: 'R-1042',
      stuck: 'No reply for 4 minutes while running the tests.',
    },
  };
}
