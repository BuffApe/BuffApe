import { describe, expect, it } from 'vitest';
import type { RouteDef } from '../route.ts';
import * as content from './content.ts';

describe('content routes', () => {
  const routes = (Object.values(content) as unknown[]).filter(
    (v): v is RouteDef => typeof v === 'object' && v !== null && 'method' in v && 'path' in v,
  );

  it('open only the published read to a device in profile mode', () => {
    expect(routes.length).toBeGreaterThan(10);
    expect(routes.filter((r) => r.actors).map((r) => r.path)).toEqual(['/v1/content/:kind/:key']);
    for (const r of routes.filter((r) => r.path.startsWith('/v1/admin/')))
      expect(r.roles, r.path).toEqual(['owner']);
  });
});
