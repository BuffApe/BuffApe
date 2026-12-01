import { expect, it } from 'vitest';
import { isAgentChoice } from './approvals.ts';
import { autoChoiceSchema, revertCommand } from './workbench-autopilot.ts';
import { workFactsSchema } from './workbench-work.ts';

const signature = {
  by: 'person@example.test',
  at: '2026-11-06T12:00:00.000Z',
  commit: 'a'.repeat(40),
  fingerprint: 'r:d:s',
};
it.each(['brief', 'plan', 'brand', 'journeys', 'structure', 'prototype'] as const)(
  'keeps the %s saved step additive, without an approval or signature',
  (step) => {
    const choice = {
      step,
      agent: 'claude',
      by: signature.by,
      at: signature.at,
      commit: signature.commit,
    };
    expect(autoChoiceSchema.parse(choice)).toEqual(choice);
  },
);
it.each(['clear', 'warm', 'bold', 'neutral', 'soft'] as const)(
  'records a brand choice for the %s starter',
  (direction) => {
    const choice = { step: 'brand', agent: 'claude', ...signature, direction };
    expect(autoChoiceSchema.parse(choice).direction).toBe(direction);
  },
);
it('keeps old work facts valid and preserves optional studio attribution', () => {
  const old = { worktrees: [], clashes: [], merging: null };
  expect(workFactsSchema.parse(old)).toEqual(old);
  const choice = {
    step: 'merge',
    agent: 'codex',
    by: signature.by,
    at: signature.at,
    commit: signature.commit,
    change: 'C-001',
    revert: `git revert -m 1 ${signature.commit}`,
  };
  expect(workFactsSchema.parse({ ...old, autopilot: [choice] }).autopilot).toEqual([choice]);
  for (const [revert, ok] of [
    [`git revert -m 2 ${signature.commit}`, true],
    [`git revert -m 3 ${signature.commit}`, false],
  ] as const)
    expect(autoChoiceSchema.safeParse({ ...choice, revert }).success, revert).toBe(ok);
  expect(autoChoiceSchema.safeParse({ ...choice, change: undefined }).success).toBe(false);
  expect(autoChoiceSchema.safeParse({ ...choice, step: 'brand' }).success).toBe(false);
  expect(autoChoiceSchema.safeParse({ ...choice, step: 'brand', revert: undefined }).success).toBe(
    true,
  );
});
it('only an unruled all-agent record is replaceable; human approvals stay immutable', () => {
  const approval = { kind: 'brand' as const, signatures: [{ ...signature, agent: 'codex' }] };
  expect(isAgentChoice(approval)).toBe(true);
  expect(isAgentChoice(undefined)).toBe(false);
  expect(isAgentChoice({ ...approval, signatures: [] })).toBe(false);
  expect(isAgentChoice({ ...approval, signatures: [signature] })).toBe(false);
  expect(isAgentChoice({ ...approval, signatures: [...approval.signatures, signature] })).toBe(
    false,
  );
  expect(isAgentChoice({ ...approval, rule: { kind: 'one', of: [signature.by] } })).toBe(false);
});

const [base, head, main, other] = ['b', 'a', 'c', 'd'].map((c) => c.repeat(40)) as [
  string,
  string,
  string,
  string,
];
it('refuses a chained or malformed revert command (the dots are escaped, not wildcards)', () => {
  const choice = (revert: string) => ({
    step: 'merge' as const,
    agent: 'codex',
    by: signature.by,
    at: signature.at,
    commit: head,
    change: 'C-001',
    revert,
  });
  expect(autoChoiceSchema.safeParse(choice(`git revert ${base}..${head}`)).success).toBe(true);
  for (const bad of [
    `git revert ${base}&&${head}`,
    `git revert ${base}; ${head}`,
    `git revert ${base}||${head}`,
    `git revert ${base} | ${head}`,
    `git revert ${base}\`${head}\``,
    `git revert ${base}$(${head})`,
    `git revert ${base}.${head}`,
    `git revert ${base}xx${head}`,
    `git revert ${base}..${head} && rm -rf .`,
    `git revert ${base}\n${head}`,
  ])
    expect(autoChoiceSchema.safeParse(choice(bad)).success, bad).toBe(false);
});
it('treats a head main moved to as a fast-forward, whatever the head parents are', () => {
  // The studio's catch-up merged main into the branch: the head has two parents, the second is base.
  const caught = { commit: head, parents: 2, commits: 3, merges: 1, second: base };
  expect(revertCommand(base, head, caught)).toBe(`git revert -m 2 ${head}`);
  // Main moved after the catch-up (parent 2 is not base), or the range holds another merge.
  expect(revertCommand(base, head, { ...caught, second: other })).toBeUndefined();
  expect(
    revertCommand(base, head, { commit: head, parents: 1, commits: 3, merges: 1 }),
  ).toBeUndefined();
  expect(revertCommand(base, head, { commit: head, parents: 1, commits: 3, merges: 0 })).toBe(
    `git revert ${base}..${head}`,
  );
  expect(revertCommand(base, head, { commit: head, parents: 1, commits: 1, merges: 0 })).toBe(
    `git revert ${head}`,
  );
  // A merge commit main made: its first parent is main's own side.
  expect(revertCommand(base, head, { commit: main, parents: 2, commits: 2, merges: 0 })).toBe(
    `git revert -m 1 ${main}`,
  );
  expect(revertCommand(base, head, { commit: main, parents: 1, commits: 2 })).toBeUndefined();
});
