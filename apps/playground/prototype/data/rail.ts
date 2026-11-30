// The console's rail for v0.7.3's grouped-rail scenes: the playground's own rail grouped, and a
// console with many extensions under a few groups. Labels are catalog keys; an extension's made-up
// words are plain. Ungrouped sections stay where they are today: the Overview, the product's, and
// an extension's that names no group. Then the groups: an extension's own, in the order first
// named, then BuffCore's (Members, Product, System); a section naming a group joins its end.
import type * as admin from '../../admin/src/prototype/views.ts';

type Section = admin.SceneRailSection;

const overview: Section = {
  key: 'overview',
  items: [{ id: 'overview', label: 'admin.rail.overview', icon: 'eye' }],
};

const members = 'admin.rail.group.members';
const product = 'admin.rail.group.product';
const system = 'admin.rail.group.system';

/** BuffCore's own sections, each in its group. */
const core: Section[] = [
  {
    key: 'people',
    group: members,
    title: 'admin.rail.people',
    items: [
      { id: 'accounts', label: 'admin.rail.accounts', icon: 'users' },
      { id: 'profiles', label: 'admin.rail.profiles', icon: 'user' },
    ],
  },
  {
    key: 'rights',
    group: members,
    items: [{ id: 'rights', label: 'admin.rights.title', icon: 'shield-check' }],
  },
  {
    key: 'inbox',
    group: members,
    title: 'admin.rail.inbox',
    items: [
      { id: 'reviews', label: 'admin.rail.reviews', icon: 'inbox' },
      { id: 'safety', label: 'admin.rail.safety', icon: 'shield-check' },
      { id: 'support', label: 'admin.rail.support', icon: 'circle-help' },
      { id: 'alerts', label: 'admin.rail.alerts', icon: 'circle-alert' },
    ],
  },
  {
    key: 'content',
    group: product,
    title: 'admin.rail.content',
    items: [
      { id: 'items', label: 'admin.rail.contentItems', icon: 'file-text' },
      { id: 'sets', label: 'admin.rail.contentSets', icon: 'layers' },
      { id: 'runs', label: 'admin.rail.contentRuns', icon: 'list-checks' },
      { id: 'translations', label: 'admin.rail.contentTranslations', icon: 'globe' },
    ],
  },
  {
    key: 'ai',
    group: product,
    title: 'admin.rail.ai',
    items: [
      { id: 'calls', label: 'admin.rail.aiCalls', icon: 'sparkles' },
      { id: 'ai-profiles', label: 'admin.rail.aiProfiles', icon: 'sliders-horizontal' },
      { id: 'usage', label: 'admin.rail.aiUsage', icon: 'tag' },
    ],
  },
  {
    key: 'analytics',
    group: product,
    items: [{ id: 'analytics', label: 'admin.rail.analytics', icon: 'search' }],
  },
  {
    key: 'automation',
    group: product,
    title: 'admin.rail.automation',
    items: [
      { id: 'approvals', label: 'admin.approvals.title', icon: 'circle-check' },
      { id: 'rules', label: 'admin.rules.title', icon: 'sliders-horizontal' },
      { id: 'playbooks', label: 'admin.rail.playbooks', icon: 'book-open' },
    ],
  },
  {
    key: 'operations',
    group: system,
    title: 'admin.rail.operations',
    items: [
      { id: 'errors', label: 'admin.rail.errors', icon: 'triangle-alert' },
      { id: 'status', label: 'admin.rail.status', icon: 'circle-check' },
      { id: 'jobs', label: 'admin.jobs.title', icon: 'triangle-alert' },
      { id: 'switches', label: 'admin.rail.killSwitches', icon: 'sliders-horizontal' },
    ],
  },
  {
    key: 'admin',
    group: system,
    title: 'admin.rail.admin',
    items: [
      { id: 'operators', label: 'admin.rail.operators', icon: 'users' },
      { id: 'invites', label: 'admin.rail.invites', icon: 'tag' },
      { id: 'audit', label: 'admin.rail.audit', icon: 'file-text' },
      { id: 'services', label: 'admin.rail.services', icon: 'power' },
      { id: 'environment', label: 'admin.rail.environment', icon: 'settings' },
    ],
  },
];

/** The playground's rail: its Notes and its three extensions ungrouped, as today. */
export const playgroundRail: Section[] = [
  overview,
  {
    key: 'playground',
    title: 'playground.rail.section',
    items: [{ id: 'notes', label: 'playground.rail.notes', icon: 'book-open' }],
  },
  {
    key: 'feedback',
    items: [{ id: 'feedback', label: 'feedback.admin.rail', icon: 'mail' }],
  },
  {
    key: 'payments',
    items: [{ id: 'payments', label: 'payments.admin.rail', icon: 'credit-card' }],
  },
  {
    key: 'waitlist',
    items: [{ id: 'waitlist', label: 'waitlist.admin.rail', icon: 'users' }],
  },
  ...core,
];

const ext = (key: string, label: string, icon: Section['items'][number]['icon']) => ({
  key,
  items: [{ id: key, label, icon }],
});

/** Nine extensions under two groups of their own and BuffCore's System. */
export const manyExtensionsRail: Section[] = [
  overview,
  { ...ext('workers', 'Workers', 'layers'), group: 'Infrastructure' },
  { ...ext('queue', 'Queue', 'list-checks'), group: 'Infrastructure' },
  { ...ext('imports', 'Imports', 'file-text'), group: 'Infrastructure' },
  { ...ext('search-index', 'Search index', 'search'), group: 'Infrastructure' },
  { ...ext('storage', 'Storage', 'layers'), group: 'Infrastructure' },
  { ...ext('plans', 'Plans', 'tag'), group: 'Business' },
  { ...ext('invoices', 'Invoices', 'credit-card'), group: 'Business' },
  { ...ext('partners', 'Partners', 'users'), group: 'Business' },
  ...core,
  { ...ext('vault', 'Vault', 'lock'), group: system },
];
