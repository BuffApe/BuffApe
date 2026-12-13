import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  bucket,
  ERROR_AREAS,
  ERROR_CODES,
  EVENTS,
  type EventProps,
  extensionName,
  filesRange,
  LIBRARY,
  MCP_TOOLS,
  PLACES,
  rangeLabels,
  secondsRange,
  type UsageEvent,
} from './events.ts';

const packages = join(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(packages, path), 'utf8');

describe('the one list', () => {
  it("holds contract 7's seventeen events, each property of a closed kind", () => {
    expect(Object.keys(EVENTS)).toEqual([
      'studio_opened',
      'create_finished',
      'agent_connected',
      'loop_step_done',
      'preview_started',
      'place_opened',
      'agent_turn_finished',
      'check_finished',
      'change_merged',
      'extension_added',
      'deploy_finished',
      'upgrade_finished',
      'update_notice',
      'error_shown',
      'community_action',
      'install_merged',
      'mcp_tool_used',
    ]);
    const open = Object.entries(EVENTS).flatMap(([name, event]) =>
      Object.entries(event.props)
        .filter(([, prop]) => prop.kind === 'install')
        .map(([key]) => `${name}.${key}`),
    );
    expect(open).toEqual(['install_merged.from']);
    for (const event of Object.values(EVENTS)) expect(event.props).not.toHaveProperty('surface');
  });

  it('types each event from its declaration', () => {
    expectTypeOf<EventProps<'check_finished'>>().toEqualTypeOf<
      {
        surface: 'studio' | 'terminal' | 'agent';
      } & { kind: 'types' | 'lint' | 'tests' | 'sizes'; ok: boolean }
    >();
    const event: UsageEvent = {
      name: 'change_merged',
      at: '2026-12-12T00:00:00.000Z',
      props: { surface: 'agent', files: '5-20' },
    };
    expect(event.name).toBe('change_merged');
    // @ts-expect-error: an event outside the list has no type.
    const unknown: UsageEvent = { name: 'page_viewed', at: '', props: { surface: 'studio' } };
    expect(unknown).toBeDefined();
  });
});

describe('ranges', () => {
  it('label buckets from their bounds, a bound going above', () => {
    expect(rangeLabels([5, 15])).toEqual(['0-5', '5-15', '15+']);
    expect(bucket(0, [5, 15])).toBe('0-5');
    expect(bucket(5, [5, 15])).toBe('5-15');
    expect(bucket(99, [5, 15])).toBe('15+');
    expect(secondsRange(42)).toBe('15-60');
    expect(filesRange(1)).toBe('0-2');
  });
});

describe('the fixed lists stay in step with what they name', () => {
  it("the library is BuffCore's packages that define an extension", () => {
    const defined = readdirSync(packages)
      .filter((dir) => {
        try {
          return read(`${dir}/src/server.ts`).includes('defineExtension(');
        } catch {
          return false;
        }
      })
      .map((dir) => JSON.parse(read(`${dir}/package.json`)).name);
    expect([...LIBRARY]).toEqual(defined.sort());
    expect(extensionName('@buffcore/feedback')).toBe('@buffcore/feedback');
    expect(extensionName('@someone/thing')).toBe('custom');
  });

  it("the places are the studio's pages", () => {
    const types = read('admin-shell/src/workbench/studio/types.ts');
    const block = (from: string) => types.slice(types.indexOf(from)).split(';')[0] as string;
    const quoted = (text: string) => [...text.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
    const pages = [
      ...quoted(block('export type LoopStage')),
      ...quoted(block('export type StudioPage')),
    ];
    expect([...PLACES].sort()).toEqual(pages.sort());
  });

  it("the MCP tools are `ape mcp`'s", () => {
    const mcp = read('cli/src/commands/mcp.ts');
    const commands = read('cli/src/commands/mcp-commands.ts');
    const report = read('cli/src/commands/mcp-report.ts');
    const tools = [
      ...[...`${mcp}${report}`.matchAll(/registerTool\(\s*'([a-z_]+)'/g)].map((m) => m[1]),
      ...[...commands.matchAll(/^ {2}([a-z_]+): \{/gm)].map((m) => m[1]),
    ];
    expect([...MCP_TOOLS].sort()).toEqual(tools.sort());
  });

  it("the error codes are a short list, and the routes' codes are the ones they answer", () => {
    for (const list of [ERROR_AREAS, ERROR_CODES]) {
      expect(list.length).toBeGreaterThanOrEqual(10);
      expect(list.length).toBeLessThanOrEqual(15);
      for (const value of list) expect(value).toMatch(/^[a-z]+(_[a-z]+)*$/);
    }
    const routes = [
      'cli/src/commands/ui/agents-route.ts',
      'cli/src/commands/ui/prototype-comp-route.ts',
      'cli/src/commands/ui/start-sources-route.ts',
      'admin-shell/src/workbench/studio/content/actions.ts',
    ].map(read);
    const answered = routes.flatMap((text) =>
      [...text.matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]),
    );
    for (const code of answered) expect(ERROR_CODES).toContain(code);
  });
});
