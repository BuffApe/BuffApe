import type { AutomationConfig } from '@buffcore/modules/automation';

/**
 * BuffCore's two automation purposes under the playground's classes: replies to reports read what
 * a member wrote (`support`, which receives `content`); the weekly summary sees counts only.
 * Playbooks are in `playbooks/` (BuffCore's default).
 */
export const automation: AutomationConfig = {
  classes: {
    'support.draft_reply': 'support',
    'ops.weekly_summary': 'authoring',
  },
};
