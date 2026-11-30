import { ok, route } from '@buffcore/contracts';
import { handle } from '@buffcore/server';
import { describe, expect, it } from 'vitest';
import { toolOf } from './mcp-tools.ts';

describe('MCP tool descriptions before products enforce AI doors', () => {
  it.each([false, true])(
    'uses the method and path for an undescribed offered route (action: %j)',
    (action) => {
      const contract = route({
        method: action ? 'POST' : 'GET',
        path: '/v1/example',
        name: 'example',
        response: ok,
        mcp: true,
        ...(action ? { action: { risk: 'low' as const } } : {}),
      });
      const tool = toolOf({
        module: 'example',
        key: 'example.example',
        ...handle(contract, async () => ({ ok: true as const })),
      });
      const fallback = `${contract.method} ${contract.path}`;
      expect(tool.description).toBe(
        action
          ? `${fallback} Its rule decides what a call does: it runs, waits for a person to approve it in the inbox (answering { waiting: { itemId, displayId } }), or is refused. With no rule, it waits.`
          : fallback,
      );
    },
  );
});
