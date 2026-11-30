import type { ProductInfo } from './admin-context.ts';
import type { AdminSection } from './registry.ts';
import { AuditLogScreen } from './screens/AuditLog.tsx';
import { ApiKeysScreen } from './screens/admin/api-keys/ApiKeysScreen.tsx';
import { ServicesScreen } from './screens/admin/services/ServicesScreen.tsx';
import { AiCallsScreen } from './screens/ai/AiCallsScreen.tsx';
import { ProfilesScreen } from './screens/ai/ProfilesScreen.tsx';
import { UsageScreen } from './screens/ai/UsageScreen.tsx';
import { AnalyticsScreen } from './screens/analytics/AnalyticsScreen.tsx';
import { ApprovalsScreen } from './screens/approvals/ApprovalsScreen.tsx';
import { AssistantScreen } from './screens/assistant/AssistantScreen.tsx';
import { PlaybooksScreen } from './screens/automation/PlaybooksScreen.tsx';
import { contentSection } from './screens/content/section.ts';
import { EnvironmentScreen } from './screens/Environment.tsx';
import { ErrorsScreen } from './screens/errors/ErrorsScreen.tsx';
import { InviteCodesScreen } from './screens/InviteCodes.tsx';
import { inboxSection } from './screens/inbox/section.ts';
import { DeadJobsScreen } from './screens/jobs/DeadJobsScreen.tsx';
import { OperatorsScreen } from './screens/operators/OperatorsScreen.tsx';
import { KillSwitchesScreen } from './screens/ops/KillSwitches.tsx';
import { StatusScreen } from './screens/ops/StatusScreen.tsx';
import { OverviewScreen } from './screens/overview/OverviewScreen.tsx';
import { peopleSection } from './screens/people/people-section.ts';
import { rightsSection } from './screens/rights/section.ts';
import { RulesScreen } from './screens/rules/RulesScreen.tsx';

const owner = ['owner'] as const;

/** The Overview, first in the rail (before the product's sections) at `/`, with no title. */
export const overviewSection: AdminSection = {
  key: 'overview',
  items: [
    {
      key: 'overview',
      path: '/',
      label: 'admin.rail.overview',
      icon: 'eye',
      roles: owner,
      screen: OverviewScreen,
    },
  ],
};

const ai: AdminSection = {
  key: 'ai',
  label: 'admin.rail.ai',
  items: [
    {
      key: 'calls',
      path: '/ai/calls',
      label: 'admin.rail.aiCalls',
      icon: 'sparkles',
      roles: owner,
      screen: AiCallsScreen,
    },
    {
      key: 'profiles',
      path: '/ai/profiles',
      label: 'admin.rail.aiProfiles',
      icon: 'sliders-horizontal',
      roles: owner,
      screen: ProfilesScreen,
    },
    {
      key: 'usage',
      path: '/ai/usage',
      label: 'admin.rail.aiUsage',
      icon: 'tag',
      roles: owner,
      screen: UsageScreen,
    },
  ],
};

const analytics: AdminSection = {
  key: 'analytics',
  items: [
    {
      key: 'analytics',
      path: '/analytics',
      label: 'admin.rail.analytics',
      icon: 'search',
      roles: owner,
      screen: AnalyticsScreen,
    },
  ],
};

const assistantSection: AdminSection = {
  key: 'assistant',
  items: [
    {
      key: 'assistant',
      path: '/assistant',
      label: 'admin.assistant.title',
      icon: 'sparkles',
      screen: AssistantScreen,
    },
  ],
};

const automation: AdminSection = {
  key: 'automation',
  label: 'admin.rail.automation',
  items: [
    {
      key: 'approvals',
      path: '/automation/approvals',
      label: 'admin.approvals.title',
      icon: 'circle-check',
      // A rule's approvers, by their roles (an Owner approves every call), as the server decides.
      shown: (me) => Boolean(me.operator?.roles.includes('owner') || me.operator?.approves),
      screen: ApprovalsScreen,
    },
    {
      key: 'rules',
      path: '/automation/rules',
      label: 'admin.rules.title',
      icon: 'sliders-horizontal',
      roles: owner,
      screen: RulesScreen,
    },
    {
      key: 'playbooks',
      path: '/automation/playbooks',
      label: 'admin.rail.playbooks',
      icon: 'book-open',
      roles: owner,
      screen: PlaybooksScreen,
    },
  ],
};

const operations: AdminSection = {
  key: 'operations',
  label: 'admin.rail.operations',
  items: [
    {
      key: 'errors',
      path: '/operations/errors',
      label: 'admin.rail.errors',
      icon: 'triangle-alert',
      roles: owner,
      screen: ErrorsScreen,
    },
    {
      key: 'status',
      path: '/operations/status',
      label: 'admin.rail.status',
      icon: 'circle-check',
      roles: owner,
      screen: StatusScreen,
    },
    {
      key: 'jobs',
      path: '/operations/jobs',
      label: 'admin.jobs.title',
      icon: 'triangle-alert',
      roles: owner,
      screen: DeadJobsScreen,
    },
    {
      key: 'switches',
      path: '/operations/switches',
      label: 'admin.rail.killSwitches',
      icon: 'sliders-horizontal',
      roles: owner,
      screen: KillSwitchesScreen,
    },
  ],
};

/** Admin › API keys shows when a machine door is on (`api-keys` or `mcp-server`). */
const admin = (product: ProductInfo): AdminSection => ({
  key: 'admin',
  label: 'admin.rail.admin',
  items: [
    {
      key: 'operators',
      path: '/admin/operators',
      label: 'admin.rail.operators',
      icon: 'users',
      roles: owner,
      screen: OperatorsScreen,
    },
    {
      key: 'invites',
      path: '/admin/invite-codes',
      label: 'admin.rail.invites',
      icon: 'tag',
      roles: owner,
      screen: InviteCodesScreen,
    },
    ...(['api-keys', 'mcp-server'].some((f) => product.features.includes(f))
      ? [
          {
            key: 'api-keys',
            path: '/admin/api-keys',
            label: 'admin.rail.apiKeys',
            icon: 'lock',
            roles: owner,
            screen: ApiKeysScreen,
          } as const,
        ]
      : []),
    {
      key: 'audit',
      path: '/admin/audit',
      label: 'admin.rail.audit',
      icon: 'file-text',
      roles: owner,
      screen: AuditLogScreen,
    },
    {
      key: 'services',
      path: '/admin/services',
      label: 'admin.rail.services',
      icon: 'power',
      roles: owner,
      screen: ServicesScreen,
    },
    {
      key: 'environment',
      path: '/admin/environment',
      label: 'admin.rail.environment',
      icon: 'settings',
      roles: owner,
      screen: EnvironmentScreen,
    },
  ],
});

/**
 * BuffCore's own rail sections, in rail order, each in its group (Members, Product, System), shown
 * after the product's (the Overview, first of all, is `overviewSection`). To add one, build its
 * `AdminSection` in your screens folder (`screens/<area>/section.ts`) and add one line here;
 * `feature` shows it only when the product turned that feature on. A section whose items depend
 * on the product (People shows Profiles only with the `profiles` feature) is a function of it.
 */
const members = 'admin.rail.group.members';
const productGroup = 'admin.rail.group.product';
const system = 'admin.rail.group.system';

const sections: readonly {
  section: AdminSection | ((product: ProductInfo) => AdminSection);
  group: string;
  feature?: string;
}[] = [
  { section: peopleSection, group: members },
  { section: rightsSection, group: members },
  { section: inboxSection, group: members },
  { section: contentSection, group: productGroup },
  { section: ai, group: productGroup, feature: 'ai' },
  { section: analytics, group: productGroup, feature: 'analytics' },
  { section: automation, group: productGroup, feature: 'automation' },
  { section: assistantSection, group: productGroup, feature: 'assistant' },
  { section: operations, group: system },
  { section: admin, group: system },
];

/** BuffCore's own screens, for what the product turned on. */
export function coreSections(product: ProductInfo): AdminSection[] {
  return sections
    .filter((s) => !s.feature || product.features.includes(s.feature))
    .map((s) => ({
      ...(typeof s.section === 'function' ? s.section(product) : s.section),
      group: s.group,
    }));
}
