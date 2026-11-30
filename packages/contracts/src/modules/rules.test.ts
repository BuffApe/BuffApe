import { describe, expect, it } from 'vitest';
import { ActionRule, approveCall, listRules, Rule, rejectCall, setRules } from './rules.ts';

describe('rules', () => {
  it('reads a rule: who, conditions on the input, what the call does', () => {
    const rule = {
      who: ['machines', 'agents'],
      when: [['body.amount', '>', 100]],
      do: 'approve',
      approvers: ['owner'],
      edit: true,
    };
    expect(ActionRule.parse(rule)).toEqual(rule);
    expect(Rule.parse({ action: 'till.refund', do: 'run' })).toEqual({
      action: 'till.refund',
      do: 'run',
    });
    // Approvers and edit only with approve; a field of the input only; nothing unknown.
    expect(ActionRule.safeParse({ do: 'run', approvers: ['owner'] }).success).toBe(false);
    expect(ActionRule.safeParse({ do: 'refuse', edit: true }).success).toBe(false);
    expect(ActionRule.safeParse({ do: 'run', when: [['amount', '>', 1]] }).success).toBe(false);
    expect(ActionRule.safeParse({ do: 'run', when: [['body.a', '~', 1]] }).success).toBe(false);
    expect(ActionRule.safeParse({ do: 'maybe' }).success).toBe(false);
    expect(ActionRule.safeParse({ do: 'run', unless: 'run' }).success).toBe(false);
  });

  it('are set by the Owner only, asked first; a waiting call is decided only by a person', () => {
    expect(listRules.roles).toEqual(['owner']);
    expect(setRules.roles).toEqual(['owner']);
    expect(setRules.action).toEqual({ risk: 'high', alwaysHuman: true });
    expect(setRules.body.parse({ rules: null })).toEqual({ rules: null });
    for (const r of [approveCall, rejectCall]) {
      expect(r.action.alwaysHuman).toBe(true);
      expect(r).not.toHaveProperty('mcp');
    }
  });
});
