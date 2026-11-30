import type { HttpClient } from './http.ts';
import type { Ctx } from './module.ts';

/**
 * An extension's one way out (EXTENSIONS.md): the outbound HTTP helper bound to the hosts its
 * grant gives it, which refuses any other host before anything is sent. It works in the
 * extension's own handlers and jobs (`ctx.extension`, set by the kernel); anywhere else it may
 * call no host. BuffCore's own packages use `ctx.app.http`.
 */
export function outbound(ctx: Ctx): HttpClient {
  const granted = ctx.extension ? ctx.app.composition.extensions.get(ctx.extension) : undefined;
  const hosts = granted?.hosts ?? [];
  return {
    async request(req) {
      const host = new URL(req.url).hostname.toLowerCase();
      if (!hosts.includes(host)) {
        const who = ctx.extension ? `Extension "${ctx.extension}"` : 'This call';
        const allowed = hosts.length ? `only ${hosts.join(', ')}` : 'no host';
        throw new Error(
          `${who} may call ${allowed}, not ${host}: add ${host} to its hosts and its grant (ape add), or don't call it. outbound(ctx) works in an extension's own handlers and jobs.`,
        );
      }
      return ctx.app.http.request(req);
    },
  };
}

/** The context an extension's handler or job runs in: its key on it, for `outbound(ctx)`. */
export const asExtension = (ctx: Ctx, module: string): Ctx =>
  ctx.app.composition.extensions.has(module) ? { ...ctx, extension: module } : ctx;
