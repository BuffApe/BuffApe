import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { MCP_PATH } from '@buffcore/contracts/connect';
import type { ModuleManifest } from '@buffcore/server';
import { getAuth } from '../identity/index.ts';
import { AUTH_PATH, MCP_SCOPES, mcpResource, oauthIssuer } from './oauth.ts';

/**
 * How an MCP client finds out to sign in (CONNECT.md), with `mcp-server` on: the MCP server's
 * protected-resource metadata (RFC 9728), naming the sign-in library as its authorization server,
 * and that server's metadata (RFC 8414), from the library. OAuth's form-encoded requests (the
 * token and revocation endpoints) reach the library as sent (identity's plugin).
 */
export const oauthRoutes: NonNullable<ModuleManifest['plugin']> = async (fastify, app) => {
  if (!app.product.features.includes('mcp-server')) return;

  fastify.get(`/.well-known/oauth-protected-resource${MCP_PATH}`, async () => ({
    resource: mcpResource(app),
    authorization_servers: [oauthIssuer(app)],
    scopes_supported: MCP_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: app.product.name,
  }));

  // The issuer (`<api>/v1/auth`) has a path, so its metadata is at the root with the path after.
  const metadata = oauthProviderAuthServerMetadata(getAuth(app) as never);
  fastify.get(`/.well-known/oauth-authorization-server${AUTH_PATH}`, async (request, reply) => {
    const answer = await metadata(new Request(new URL(request.url, app.env.APE_API_URL)));
    const cache = answer.headers.get('cache-control');
    if (cache) reply.header('cache-control', cache);
    return reply.type('application/json').send(await answer.text());
  });
};
