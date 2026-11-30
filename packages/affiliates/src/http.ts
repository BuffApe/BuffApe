import type { ModuleManifest } from '@buffcore/server';

/**
 * Product-owned HTTP bridge. Call from the product's plugin before serving requests: extensions
 * cannot register raw HTTP. The schema action still does all validation, access and click writes.
 */
export const affiliateRedirects: NonNullable<ModuleManifest['plugin']> = async (server) => {
  server.addHook('onSend', async (request, reply, payload) => {
    if (request.routeOptions.config.key !== 'affiliates.click' || reply.statusCode !== 200)
      return payload;
    const answer = JSON.parse(String(payload)) as { location: string; cookie: string };
    reply
      .code(302)
      .header('location', answer.location)
      .header('set-cookie', answer.cookie)
      .header('cache-control', 'no-store')
      .header('content-type', 'text/plain');
    return '';
  });
};
