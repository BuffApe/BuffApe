// The waitlist extension's screens (@buffcore/waitlist, E4): the public launch page, the status page
// from the emailed link, and the Owner's list with the batch to invite. Added in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { waitlistEntries, waitlistStatus, waitlistSummary } from './data/waitlist.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const launch = {
  productName: 'Playground',
  email: '',
  onEmail: tap,
  onJoin: tap,
  joining: false,
  website: '',
  onWebsite: tap,
};
const status = {
  productName: 'Playground',
  ...waitlistStatus,
  invited: false,
  onCopy: tap,
  onLeave: tap,
};
const list = {
  summary: waitlistSummary,
  entries: waitlistEntries,
  count: '25',
  onCount: tap,
  onInvite: tap,
};

export const waitlistScenes: SceneInput<{ app: typeof app; admin: typeof admin }>[] = [
  {
    key: 'waitlist-launch',
    title: 'Waitlist · the launch page, from a friend’s link',
    surface: 'app',
    view: 'WaitlistLaunchView',
    props: { ...launch, email: 'ines.moreno@example.test', referred: true },
  },
  {
    key: 'waitlist-joined',
    title: 'Waitlist · joined: check your email',
    surface: 'app',
    view: 'WaitlistLaunchView',
    props: { ...launch, joined: true },
  },
  {
    key: 'waitlist-status',
    title: 'Waitlist · you’re on the list, with your place and referral link',
    surface: 'app',
    view: 'WaitlistStatusView',
    props: status,
  },
  {
    key: 'waitlist-invited',
    title: 'Waitlist · invited',
    surface: 'app',
    view: 'WaitlistStatusView',
    props: { ...status, place: null, invited: true },
  },
  {
    key: 'waitlist-admin',
    title: 'Waitlist · the Owner sees the list and its sources, and invites a batch',
    surface: 'admin',
    view: 'WaitlistView',
    props: list,
  },
  {
    key: 'waitlist-admin-invited',
    title: 'Waitlist · a batch invited',
    surface: 'admin',
    view: 'WaitlistView',
    props: { ...list, count: '', invitedNow: 25 },
  },
];

export const waitlistFlows: Flow[] = [
  {
    key: 'join-the-waitlist',
    title: 'Someone joins the waitlist, moves up, and is invited',
    steps: [
      { scene: 'waitlist-launch', caption: 'A friend’s link brings them; they give their email.' },
      {
        scene: 'waitlist-joined',
        caption: 'The link to their place is on its way to their inbox.',
      },
      {
        scene: 'waitlist-status',
        caption: 'The emailed link confirms the address and shows their place and referral link.',
      },
      {
        scene: 'waitlist-admin',
        caption:
          'The Owner sees the list and its sources (an audited read) and invites the next 25.',
      },
      { scene: 'waitlist-admin-invited', caption: 'The batch is marked invited and emailed.' },
      { scene: 'waitlist-invited', caption: 'Their page says their turn has come.' },
    ],
  },
];
