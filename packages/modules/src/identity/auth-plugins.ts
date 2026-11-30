import { type App, registry } from '@buffcore/server';
import {
  type AuthContext,
  type BetterAuthPlugin,
  type DBFieldAttribute,
  getAuthTables,
} from 'better-auth';

const SEED_METHOD = 'seed';
const provenanceField = (name: string | undefined) =>
  name === 'signInMethod' || name === 'sign_in_method';

function hasProvenanceField(fields: Record<string, DBFieldAttribute>): boolean {
  return Object.entries(fields).some(
    ([name, field]) => provenanceField(name) || provenanceField(field.fieldName),
  );
}

/** Other packages contribute their sign-in library plugins, e.g. `authPlugins.add({ mcp: mcpOAuth })`. */
export const authPlugins = registry<(app: App) => BetterAuthPlugin[]>('identity.authPlugins', {
  check: (_factory, key) =>
    key === SEED_METHOD ? '"seed" is reserved for identity seeds' : undefined,
});

function checkAuthProviderId(id: unknown): void {
  if (id === SEED_METHOD) throw new Error('Auth provider ID "seed" is reserved for identity seeds');
}

function checkUserTables(tables: AuthContext['tables']): void {
  for (const [model, table] of Object.entries(tables)) {
    if (model !== 'user' && model !== 'users' && table.modelName !== 'users') continue;
    if (hasProvenanceField(table.fields))
      throw new Error('Auth uses the reserved user field "sign_in_method"');
    if (Object.values(table.fields).some((field) => field.defaultValue === SEED_METHOD))
      throw new Error('Auth user field default "seed" is reserved for identity seeds');
  }
}

export function checkInitializedAuth({
  options,
  tables,
  socialProviders,
}: Pick<AuthContext, 'options' | 'tables' | 'socialProviders'>): void {
  for (const provider of socialProviders) checkAuthProviderId(provider.id);
  checkUserTables(tables);
  // Better Auth builds the context tables before merging the options returned by plugin init.
  checkUserTables(getAuthTables(options));
}

export function contributedAuthPlugins(app: App): BetterAuthPlugin[] {
  const plugins = [...authPlugins.entries(app).values()].flatMap((factory) => factory(app));
  for (const plugin of plugins) {
    if (plugin.id === SEED_METHOD)
      throw new Error('Auth plugin ID "seed" is reserved for identity seeds');
    checkAuthProviderId(plugin.options?.providerId);
    // Generic OAuth declares its providers here before initialization can fetch discovery metadata.
    const config: unknown = plugin.options?.config;
    if (Array.isArray(config)) {
      for (const provider of config) checkAuthProviderId(provider?.providerId);
    }
    for (const [model, table] of Object.entries(plugin.schema ?? {})) {
      if (model !== 'user' && model !== 'users' && table.modelName !== 'users') continue;
      if (hasProvenanceField(table.fields)) {
        throw new Error(
          `Auth plugin "${plugin.id}" declares the reserved user field "sign_in_method"`,
        );
      }
    }
  }
  return plugins;
}
