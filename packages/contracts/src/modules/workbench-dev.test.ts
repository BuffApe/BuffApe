import { describe, expect, it } from 'vitest';
import { stackInfoSchema } from './workbench-studio.ts';

const stack = { state: 'stopped', app: '', admin: '', api: '' };
describe('optional studio stack facts', () => {
  it('keeps the existing stack contract valid', () => {
    expect(stackInfoSchema.parse(stack)).toEqual(stack);
  });
  it('retains earlier starts, individual answers and measured Docker state', () => {
    const facts = {
      ...stack,
      state: 'running',
      earlierStart: true,
      answers: { app: false, admin: true, api: true },
      docker: 'unknown',
    };
    expect(stackInfoSchema.parse(facts)).toEqual(facts);
  });
  it('rejects invalid optional status facts', () => {
    expect(stackInfoSchema.safeParse({ ...stack, docker: 'healthy' }).success).toBe(false);
    expect(stackInfoSchema.safeParse({ ...stack, earlierStart: 'yes' }).success).toBe(false);
    expect(stackInfoSchema.safeParse({ ...stack, answers: { app: true } }).success).toBe(false);
  });
});
