import { defineModule, type ModuleManifest } from '@buffcore/server';
import { onMessage, onReport } from '../inbox/index.ts';
import { notificationKinds } from '../notifications/index.ts';
import { type AutomationConfig, setAutomationConfig } from './config.ts';
import { decisionRoutes } from './decisions.ts';
import { dialRoutes } from './dials.ts';
import {
  draftConversationJob,
  draftConversationPurpose,
  draftOnMessage,
} from './draft-conversation.ts';
import { draftOnReport, draftReplyJob, draftReplyPurpose } from './draft-reply.ts';
import { draftRoutes } from './drafts.ts';
import { AutomationSummary } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { playbookRoutes, playbooksPlugin } from './playbooks.ts';
import { summaryJob, summaryKinds, summaryPurpose, summaryRoutes } from './summary.ts';

/** The `automation` feature (AUTOMATION.md): dials, AI drafts, playbooks and the weekly summary. */
export function automationModule(config: AutomationConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'automation',
    description:
      "Automation: a dial per action (Off, Draft, Ask first), kept as its rule for machines and agents, decides what a machine's or an agent's call to it does; a call that waits is an AI draft in the inbox, which a person approves, edits or rejects. Playbooks are the product's Markdown files. Reports in Support and extension conversations get AI-drafted replies to edit and send, when the purpose's class may see their data. A weekly summary of the business is written for the Owners and emailed.",
    requires: { modules: ['ai', 'rules'] },
    entities: [AutomationSummary],
    migrations,
    routes: [...dialRoutes, ...draftRoutes, ...decisionRoutes, ...playbookRoutes, ...summaryRoutes],
    plugin: playbooksPlugin,
    contributes: [
      onReport.add(draftOnReport),
      notificationKinds.add(summaryKinds),
      onMessage.add(draftOnMessage),
    ],
    purposes: [
      summaryPurpose(config.classes['ops.weekly_summary']),
      draftReplyPurpose(config.classes['support.draft_reply']),
      draftConversationPurpose(config.classes['support.draft_reply']),
    ],
    jobs: [summaryJob(config.summaryEvery), draftReplyJob, draftConversationJob],
    catalog: { en, es },
  });
  setAutomationConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default automationModule({
  classes: { 'ops.weekly_summary': '', 'support.draft_reply': '' },
});
