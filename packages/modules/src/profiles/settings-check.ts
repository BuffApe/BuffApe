import type { ModuleManifest } from '@buffcore/server';
import { z } from 'zod';

/** A content block (contracts' `SavedBlock`, marked `x-content-block`): its settings are the block's. */
const isBlock = (schema: object) => (schema as Record<string, unknown>)['x-content-block'] === true;

/** Find declared settings keys through response objects, arrays, unions and wrappers. */
function hasSettings(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object') return false;
  if (
    'properties' in schema &&
    schema.properties &&
    typeof schema.properties === 'object' &&
    Object.hasOwn(schema.properties, 'settings') &&
    !isBlock(schema)
  )
    return true;
  return Object.values(schema).some(hasSettings);
}

/**
 * With a settings kind named (`ProfilesConfig.settingsKind`), the whole settings value is that kind:
 * an `mcp` route whose response holds `settings` must declare it at its door. Run at start.
 */
export function checkSettingsCarries(modules: readonly ModuleManifest[], kind?: string): void {
  if (!kind) return;
  for (const m of modules) {
    for (const { route } of m.routes ?? []) {
      if (!route.mcp || route.carries?.includes(kind)) continue;
      if (hasSettings(z.toJSONSchema(route.response, { unrepresentable: 'any' }))) {
        throw new Error(
          `Route "${m.key}.${route.name}" returns settings: add "${kind}" to its carries.`,
        );
      }
    }
  }
}
