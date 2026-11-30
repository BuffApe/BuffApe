// BuffCore's v0.6 operations and automation (version P2, "Operations, automation and access") as
// scenes and flows, with the made-up data in `data/operations.ts`: Status, the `apps` switch with
// "back by", Dials and Playbooks, Analytics and Translations. Access is in `access.ts`. Added to
// the prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  analytics,
  appsOff,
  coverage,
  dials,
  NOW,
  names,
  playbooks,
  spanishGaps,
  status,
  statusFresh,
  supportPlaybook,
  withApps,
} from './data/operations.ts';

/** Taps do nothing in a scene. */
const tap = () => {};

const switchesPage = { switches: withApps, names, onOff: tap, onOn: tap };

export const operationsScenes: SceneInput<{ admin: typeof admin }>[] = [
  {
    key: 'status',
    title: 'Operations › Status · the worker down, a provider degraded, push unknown',
    surface: 'admin',
    view: 'StatusView',
    props: { ...status, onRefresh: tap },
  },
  {
    key: 'status-fresh',
    title: 'Operations › Status · just started: never heard from is Unknown, a backup failed',
    surface: 'admin',
    view: 'StatusView',
    props: { ...statusFresh, onRefresh: tap },
  },
  {
    key: 'apps-switch-asking',
    title: 'Kill switches · switching the apps off asks first, with “back by”',
    surface: 'admin',
    view: 'AppsSwitchAsking',
    props: { ...switchesPage, backBy: '60', now: NOW },
  },
  {
    key: 'apps-off',
    title: 'Kill switches · the apps off (maintenance), back by 15:30, with the banner',
    surface: 'admin',
    view: 'KillSwitchesConsole',
    props: { ...switchesPage, switches: appsOff },
  },
  {
    key: 'dials',
    title: 'Automation › Dials · each action, its risk, its dial and its record',
    surface: 'admin',
    view: 'DialsScene',
    props: { dials },
  },
  {
    key: 'dials-changing',
    title: 'Automation › Dials · a dial’s sheet, Draft picked',
    surface: 'admin',
    view: 'DialsScene',
    props: { dials, change: { key: 'identity.resend_email_check', to: 'draft' } },
  },
  {
    key: 'dials-asking',
    title: 'Automation › Dials · changing a dial asks first',
    surface: 'admin',
    view: 'DialsScene',
    props: { dials, change: { key: 'identity.resend_email_check', to: 'draft' }, asking: true },
  },
  {
    key: 'playbooks',
    title: 'Automation › Playbooks · the product’s playbooks',
    surface: 'admin',
    view: 'PlaybooksView',
    props: { playbooks, onOpen: tap },
  },
  {
    key: 'playbooks-empty',
    title: 'Automation › Playbooks · none yet',
    surface: 'admin',
    view: 'PlaybooksView',
    props: { playbooks: [], onOpen: tap },
  },
  {
    key: 'playbook',
    title: 'Automation › Playbooks › Support · read-only',
    surface: 'admin',
    view: 'PlaybookView',
    props: { playbook: supportPlaybook, onBack: tap },
  },
  {
    key: 'analytics',
    title: 'Analytics · people active, live sessions, languages',
    surface: 'admin',
    view: 'AnalyticsView',
    props: { ...analytics, onAiUsage: tap },
  },
  {
    key: 'analytics-no-realtime',
    title: 'Analytics · without live sessions or AI',
    surface: 'admin',
    view: 'AnalyticsView',
    props: { ...analytics, sessions: null },
  },
  {
    key: 'translations',
    title: 'Content › Translations · coverage per language',
    surface: 'admin',
    view: 'TranslationsView',
    props: { languages: coverage, onOpen: tap },
  },
  {
    key: 'translations-es',
    title: 'Content › Translations › Spanish · words not translated, content behind',
    surface: 'admin',
    view: 'LanguageGapsView',
    props: { ...spanishGaps, onBack: tap, onOpenItem: tap },
  },
];

export const operationsFlows: Flow[] = [
  {
    key: 'maintenance',
    title: 'Maintenance: the apps off, back by a time',
    steps: [
      {
        scene: 'apps-switch-asking',
        caption: 'Switching the apps off says what changes; a time is optional.',
      },
      {
        scene: 'apps-off',
        caption: 'Off: the notice gives the time, and the console keeps working.',
      },
    ],
  },
  {
    key: 'dial-change',
    title: 'A dial changed',
    steps: [
      { scene: 'dials', caption: 'Each action with its risk, its dial and what people did.' },
      { scene: 'dials-changing', caption: 'The sheet says what each level does.' },
      { scene: 'dials-asking', caption: 'The change asks first, and says how to undo it.' },
    ],
  },
];
