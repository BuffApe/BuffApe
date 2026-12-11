import { describe, expect, it } from 'vitest';
import { AGENT_TABLE, agentRow } from './agent-table.ts';
import { AGENT_IDS, agentsFileSchema } from './workbench-agents.ts';

const rows = AGENT_TABLE as readonly import('./agent-table.ts').AgentTableRow[];
const word = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

describe('the agent table', () => {
  it('has twenty agents with unique ids, the first three direct', () => {
    expect(rows).toHaveLength(20);
    expect(new Set(AGENT_IDS).size).toBe(20);
    expect(rows.slice(0, 3).map((row) => row.path)).toEqual(['direct', 'direct', 'direct']);
    expect(rows.slice(3).every((row) => row.path === 'acp')).toBe(true);
    expect(AGENT_IDS).toEqual(rows.map((row) => row.id));
  });

  it('gives every ACP agent inert launch words and every direct agent none', () => {
    for (const row of rows) {
      expect(row.id).toMatch(/^[a-z][a-z0-9-]{1,30}$/);
      expect(row.bin).toMatch(word);
      if (row.path === 'acp')
        expect(row.acp?.every((arg) => /^(--?)?[a-z][a-z-]*$/.test(arg))).toBe(true);
      else expect(row.acp).toBeUndefined();
      for (const [key, value] of Object.entries(row.env ?? {})) {
        expect(key).toMatch(/^[A-Z][A-Z0-9_]*$/);
        expect(value).toMatch(/^[A-Za-z0-9]+$/);
      }
    }
  });

  it('links https docs, names versions plainly and keeps commands on one line', () => {
    for (const row of rows) {
      expect(row.docs).toMatch(/^https:\/\/[^\s]+$/);
      if (row.package !== undefined) expect(row.package).toMatch(/^(@[a-z0-9-]+\/)?[a-z0-9.-]+$/);
      if (row.minimum !== null) expect(row.minimum).toMatch(/^\d+\.\d+\.\d+$/);
      if (row.tested !== null) expect(row.tested).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const text of [row.install, row.installWindows, row.signIn?.run, row.signIn?.type])
        if (text !== undefined && text !== null) expect(text).not.toMatch(/[\r\n]/);
    }
  });

  it('grades how each asks, and passes only key names that are not the product own', () => {
    for (const row of rows) {
      expect(['reliably', 'gaps', 'unreliably']).toContain(row.asks);
      if (row.path === 'direct') expect(row.asks).toBe('reliably');
      for (const key of row.keys ?? []) {
        expect(key).toMatch(/^[A-Z][A-Z0-9_]*$/);
        expect(key).not.toMatch(/^(APE_|NODE_|NPM_)|^(DATABASE_URL|PATH)$/);
      }
    }
  });

  it('is what the agents file accepts, and finds each row by id', () => {
    for (const id of AGENT_IDS) {
      expect(agentRow(id).id).toBe(id);
      expect(agentsFileSchema.parse({ default: id, work: { coding: id } }).work.coding).toBe(id);
    }
    expect(() => agentsFileSchema.parse({ default: 'nobody' })).toThrow();
  });
});
