// What a call does (AUTOMATION.md): the first matching rule decides; with none, a person runs and
// a machine or an agent waits; an always-human action never runs for a machine or an agent. A kind
// a package adds is a machine unless its package says it is a person.
import type { ActionRule } from '@buffcore/contracts/rules';
import type { Actor } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { decide, matches, whoOf } from './decide.ts';

const low = { risk: 'low' } as const;
const high = { risk: 'high' } as const;
const human = { risk: 'low', alwaysHuman: true } as const;
const input = (body: unknown) => ({ params: { orderId: 'o1' }, query: {}, body });
const call = (body: unknown, mark: typeof low | typeof high | typeof human = low) => ({
  mark,
  input: input(body),
});

describe('whoOf', () => {
  it('tells people, machines and agents apart', () => {
    const operator: Actor = { kind: 'operator', id: 'o1', roles: ['owner'] };
    expect(whoOf(operator)).toBe('people');
    expect(whoOf({ kind: 'member', id: 'm1' })).toBe('people');
    expect(whoOf(null)).toBe('people');
    expect(whoOf({ ...operator, via: 'mcp' })).toBe('machines');
    expect(whoOf({ kind: 'client', id: 'k1', via: 'api-key' })).toBe('machines');
    expect(whoOf({ kind: 'agent', id: 'support.draft_reply' })).toBe('agents');
  });

  it('reads a kind a package adds as a machine unless its package says it is a person', () => {
    const machine: Actor = { kind: 'machine', id: 'k1', accountId: 'a1' };
    expect(whoOf(machine, { description: 'A machine' })).toBe('machines');
    expect(whoOf(machine, { description: 'A machine', rulesAs: 'machines' })).toBe('machines');
    // Unregistered: no definition.
    expect(whoOf(machine)).toBe('machines');
    const profile: Actor = { kind: 'profile', id: 'p1', accountId: 'a1' };
    expect(whoOf(profile, { description: 'A profile', rulesAs: 'people' })).toBe('people');
    // A definition never makes a kernel kind something else.
    const people = { description: 'Anyone', rulesAs: 'people' } as const;
    expect(whoOf({ kind: 'client', id: 'k1', via: 'api-key' }, people)).toBe('machines');
    expect(whoOf({ kind: 'agent', id: 'support.draft_reply' }, people)).toBe('agents');
    expect(whoOf({ kind: 'member', id: 'm1' }, { description: 'x' })).toBe('people');
  });
});

describe('matches', () => {
  const when = (...conditions: NonNullable<ActionRule['when']>): ActionRule => ({
    when: conditions,
    do: 'run',
  });

  it('compares numbers with numbers and text with text; a missing field never matches', () => {
    const body = { amount: 120, currency: 'eur', paid: false };
    expect(matches(when(['body.amount', '>', 100]), 'people', input(body))).toBe(true);
    expect(matches(when(['body.amount', '>=', 120]), 'people', input(body))).toBe(true);
    expect(matches(when(['body.amount', '<', 120]), 'people', input(body))).toBe(false);
    expect(matches(when(['body.amount', '<=', 120]), 'people', input(body))).toBe(true);
    expect(matches(when(['body.currency', '=', 'eur']), 'people', input(body))).toBe(true);
    expect(matches(when(['body.currency', '!=', 'eur']), 'people', input(body))).toBe(false);
    expect(matches(when(['body.currency', '>', 'abc']), 'people', input(body))).toBe(true);
    expect(matches(when(['body.paid', '=', false]), 'people', input(body))).toBe(true);
    expect(matches(when(['params.orderId', '=', 'o1']), 'people', input(body))).toBe(true);
    // Text against a number, a missing field, a field under a value that isn't an object.
    expect(matches(when(['body.amount', '>', '100']), 'people', input(body))).toBe(false);
    expect(matches(when(['body.tip', '!=', 5]), 'people', input(body))).toBe(false);
    expect(matches(when(['body.amount.cents', '>', 1]), 'people', input(body))).toBe(false);
    expect(matches(when(['body.amount', '>', 1]), 'people', input(undefined))).toBe(false);
    // Every condition must hold.
    const both = when(['body.amount', '>', 100], ['body.currency', '=', 'usd']);
    expect(matches(both, 'people', input(body))).toBe(false);
  });

  it('is about everyone without `who`, else only those it names', () => {
    const forMachines: ActionRule = { who: ['machines', 'agents'], do: 'refuse' };
    expect(matches(forMachines, 'machines', input({}))).toBe(true);
    expect(matches(forMachines, 'agents', input({}))).toBe(true);
    expect(matches(forMachines, 'people', input({}))).toBe(false);
    expect(matches({ do: 'run' }, 'people', input({}))).toBe(true);
  });
});

describe('decide', () => {
  const aboveHundred: ActionRule[] = [
    { when: [['body.amount', '>', 100]], do: 'approve', approvers: ['owner'] },
    { do: 'run' },
  ];

  it('without a rule, runs a person’s call and holds a machine’s or an agent’s by its risk', () => {
    expect(decide([], call({}), 'people')).toEqual({ do: 'run' });
    expect(decide([], call({}), 'machines')).toEqual({
      do: 'approve',
      approvers: ['owner'],
      edit: false,
    });
    expect(decide([], call({}, high), 'agents')).toEqual({
      do: 'approve',
      approvers: ['owner'],
      edit: true,
    });
  });

  it('takes the first rule that matches', () => {
    for (const who of ['people', 'machines', 'agents'] as const) {
      expect(decide(aboveHundred, call({ amount: 50 }), who)).toEqual({ do: 'run' });
      expect(decide(aboveHundred, call({ amount: 150 }), who)).toEqual({
        do: 'approve',
        approvers: ['owner'],
        edit: false,
      });
    }
    const refuse: ActionRule[] = [{ who: ['agents'], do: 'refuse' }, { do: 'run' }];
    expect(decide(refuse, call({}), 'agents')).toEqual({ do: 'refuse' });
    expect(decide(refuse, call({}), 'machines')).toEqual({ do: 'run' });
    const draft: ActionRule[] = [{ do: 'approve', approvers: ['support'], edit: true }];
    expect(decide(draft, call({}), 'people')).toEqual({
      do: 'approve',
      approvers: ['support'],
      edit: true,
    });
  });

  it('holds a person’s call when an Owner’s rule says so (people meet rules too)', () => {
    const people: ActionRule[] = [{ who: ['people'], do: 'approve' }];
    expect(decide(people, call({}), 'people')).toMatchObject({ do: 'approve' });
    expect(decide(people, call({}), 'machines')).toMatchObject({ do: 'approve' });
  });

  it('never runs an always-human action for a machine or an agent, whatever the rule says', () => {
    const run: ActionRule[] = [{ do: 'run' }];
    expect(decide(run, call({}, human), 'machines')).toEqual({
      do: 'approve',
      approvers: ['owner'],
      edit: false,
    });
    expect(decide(run, call({}, { ...human, risk: 'high' } as never), 'agents')).toMatchObject({
      do: 'approve',
      edit: true,
    });
    // A person runs it; a refusal still refuses.
    expect(decide(run, call({}, human), 'people')).toEqual({ do: 'run' });
    expect(decide([{ do: 'refuse' }], call({}, human), 'machines')).toEqual({ do: 'refuse' });
  });
});
