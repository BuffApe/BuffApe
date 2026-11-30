import type { ActionRule } from '@buffcore/contracts/rules';
import { defineEntity, p } from '@buffcore/db';

/**
 * An Owner's rules for one action, by its key (`<package>.<name>`): they replace the action's
 * defaults, first match first. An action without a row has its packages' defaults. The audit log
 * keeps the history; this keeps what is in force.
 */
export const RuleEdit = defineEntity({
  name: 'RuleEdit',
  tableName: 'rules',
  properties: {
    action: p.text().primary(),
    rules: p.json<ActionRule[]>(),
    changedAt: p.datetime(),
    changedBy: p.text(),
  },
});
