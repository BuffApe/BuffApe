import { featureConfig } from '../shared/feature-config.ts';

/** BuffCore's own purposes in `automation`, each one call (AI_GATEWAY.md). */
export const AUTOMATION_PURPOSES = ['ops.weekly_summary', 'support.draft_reply'] as const;
export type AutomationPurpose = (typeof AUTOMATION_PURPOSES)[number];

/** What a product sets about automation: `buffcoreModules(product, { automation })`. */
export interface AutomationConfig {
  /**
   * The class each of BuffCore's purposes runs under, one of the product's `ai` classes. Replies
   * are drafted only when the draft reply's class `receives` what reports hold (`content`).
   */
  classes: Readonly<Record<AutomationPurpose, string>>;
  /** The folder of the product's playbooks (Markdown), from the API's folder. Default `playbooks`. */
  playbooksDir?: string;
  /** When the weekly summary is written, as a cron pattern in UTC. Default Monday 12:00 (`0 12 * * 1`). */
  summaryEvery?: string;
}

const config = featureConfig<AutomationConfig>('automation');
export const setAutomationConfig = config.set;
/** The product's automation configuration; throws when the `automation` feature is off. */
export const automationConfig = config.get;
