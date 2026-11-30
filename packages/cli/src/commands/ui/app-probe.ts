export type AppProbe = boolean | 'blocked' | 'unprobed';
export type Probe = (url: string, studioOrigin?: string) => Promise<AppProbe>;

const loopbacks = ['127.0.0.1', '[::1]'];
const isLoopback = (host: string) => host === 'localhost' || loopbacks.includes(host);

/** The configured URLs stay stable; either loopback listener can answer a probe. */
export const probeUrl: Probe = async (value, studioOrigin) => {
  const url = URL.parse(value);
  if (!url || !isLoopback(url.hostname)) return probeAddress(value, studioOrigin);
  const answers = await Promise.all(
    loopbacks.map((host) => {
      const address = new URL(url);
      address.hostname = host;
      return probeAddress(address.href, studioOrigin);
    }),
  );
  if (answers.includes(true)) return true;
  if (answers.includes('blocked')) return 'blocked';
  return answers.includes('unprobed') ? 'unprobed' : false;
};

async function probeAddress(url: string, studioOrigin?: string): Promise<AppProbe> {
  if (studioOrigin) return probeApp(url, studioOrigin);
  try {
    await fetch(url, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

/** Check the same development route as the iframe, including the flag Metro uses for framing. */
export async function probeApp(value: string, studioOrigin: string): Promise<AppProbe> {
  const app = URL.parse(value);
  if (
    !app ||
    !['http:', 'https:'].includes(app.protocol) ||
    !isLoopback(app.hostname) ||
    app.username ||
    app.password
  )
    return 'unprobed';

  const preview = new URL(app);
  preview.pathname = `${app.pathname.replace(/\/+$/, '')}/prototype`;
  preview.search = new URLSearchParams({ embed: '1', apeNav: crypto.randomUUID() }).toString();
  preview.hash = '';
  const response = await head(preview, 1500);
  if (!response) return !!(await head(app, 500));
  // A redirect answers, but its headers do not describe the document the iframe will show.
  if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.has('location'))
    return true;
  return frameRefused(response.headers, app, new URL(studioOrigin)) ? 'blocked' : true;
}

async function head(url: URL, timeout: number): Promise<Response | undefined> {
  try {
    return await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    return undefined;
  }
}

function frameRefused(headers: Headers, app: URL, studio: URL): boolean {
  const policies = headers.get('content-security-policy')?.split(',') ?? [];
  const ancestors = policies.flatMap((policy) => {
    const directive = policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .find(([name]) => name?.toLowerCase() === 'frame-ancestors');
    return directive ? [directive.slice(1)] : [];
  });
  // Every enforced CSP must allow the parent. Frame-ancestors supersedes X-Frame-Options.
  if (ancestors.length)
    return ancestors.some((sources) => !sources.some((source) => permits(source, app, studio)));
  return (
    headers
      .get('x-frame-options')
      ?.toLowerCase()
      .split(',')
      .some((option) => {
        const value = option.trim();
        return value === 'deny' || (value === 'sameorigin' && app.origin !== studio.origin);
      }) ?? false
  );
}

function permits(source: string, app: URL, studio: URL): boolean {
  if (source.toLowerCase() === "'self'") return app.origin === studio.origin;
  if (source === '*' || source.toLowerCase() === studio.protocol) return true;
  const match = /^(?:(https?):\/\/)?(\*|[\w.-]+|\[[\da-f:.]+\])(?::(\*|\d+))?\/?$/i.exec(source);
  if (!match) return false;
  const [, scheme, host, port] = match;
  const defaultPort = studio.protocol === 'https:' ? 443 : 80;
  return (
    (scheme ? `${scheme.toLowerCase()}:` : app.protocol) === studio.protocol &&
    (host === '*' || host?.toLowerCase() === studio.hostname) &&
    (port === '*' || Number(port ?? defaultPort) === Number(studio.port || defaultPort))
  );
}
