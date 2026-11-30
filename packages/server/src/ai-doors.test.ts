import { type RouteDef, route } from '@buffcore/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { aiDoorProblems } from './ai-doors.ts';

const good = route({
  method: 'GET',
  path: '/v1/example/with/a/path/longer/than/forty/characters',
  name: 'list_examples',
  response: z.array(z.string()),
  mcp: true,
  description: 'List example names for choosing an example to read. No input is needed.',
});

const problems = (changes: Partial<RouteDef>) =>
  aiDoorProblems([{ key: 'examples.list_examples', route: { ...good, ...changes } }]);

describe('AI door descriptions', () => {
  it.each([undefined, '', ' \n '])('finds a missing description (%j)', (description) => {
    expect(problems({ description })).toEqual([
      { key: 'examples.list_examples', problem: 'no_description' },
    ]);
  });

  it.each(['List examples.', `  ${'x'.repeat(39)}  `, `${good.method} ${good.path}`])(
    'finds a thin description (%j)',
    (description) => {
      expect(problems({ description })).toEqual([
        { key: 'examples.list_examples', problem: 'thin_description' },
      ]);
    },
  );

  it('finds a method and path even with extra whitespace or different case', () => {
    expect(problems({ description: ` get  ${good.path.toUpperCase()} ` })).toEqual([
      { key: 'examples.list_examples', problem: 'thin_description' },
    ]);
  });
});

describe('AI door declarations', () => {
  it.each([undefined, '', ' \n '])('finds no door with reason %j', (closedBecause) => {
    expect(problems({ mcp: undefined, closedBecause })).toEqual([
      { key: 'examples.list_examples', problem: 'no_door' },
    ]);
  });

  it('finds both an offer and a reason it is closed', () => {
    expect(problems({ closedBecause: "An operator's console action" })).toEqual([
      { key: 'examples.list_examples', problem: 'both' },
    ]);
  });

  it('reports independent problems together and keeps their keys', () => {
    const routes = new Map([
      ['one', { ...good, description: undefined, mcp: undefined }],
      ['two', { ...good, description: 'Short', closedBecause: 'Console only' }],
    ]);
    expect(aiDoorProblems(Array.from(routes, ([key, route]) => ({ key, route })))).toEqual([
      { key: 'one', problem: 'no_description' },
      { key: 'one', problem: 'no_door' },
      { key: 'two', problem: 'thin_description' },
      { key: 'two', problem: 'both' },
    ]);
  });

  it('accepts offered and explained closed routes, including exactly 40 characters', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ description: 'x'.repeat(40) })).toEqual([]);
    expect(problems({ mcp: undefined, closedBecause: "An operator's console action" })).toEqual([]);
    expect(problems({ closedBecause: '  ' })).toEqual([]);
    expect(aiDoorProblems([])).toEqual([]);
  });
});
