// Caddy's configuration on a server, decided here and nowhere else: HTTPS for the product's
// address, the API's paths to the API, the console's settings (`/console.json`, from the server's
// own) and the console's files with their security headers, and the web app's files at its own
// address. Pure functions of the plan.
import { API_PORT, type ServerPlan } from './files.ts';

/** What a console path's first part may hold, as the Caddyfile takes it. */
export const CONSOLE_PART = /^[a-z0-9._~-]+$/;

/** What the console loads from Firebase for pages on this device (push), and nothing else. */
const FIREBASE = {
  // The service worker's own scripts (`firebase-messaging-sw.js`).
  script: ['https://www.gstatic.com'],
  // Where Firebase's web SDK registers a device's token.
  connect: [
    'https://firebaseinstallations.googleapis.com',
    'https://fcmregistrations.googleapis.com',
  ],
};

/**
 * The console's Content-Security-Policy, from what its build loads: its own scripts, styles,
 * fonts and images and the API at the same address, Firebase when push is on, and the web app in
 * the preview frame. React renders the theme's tokens as a `<style>` element (`unsafe-inline` for
 * styles only); a QR code for two-step sign-in is a `data:` image.
 */
export function consolePolicy(plan: ServerPlan): string {
  const push = (list: string[]) => (plan.push ? list.map((origin) => ` ${origin}`).join('') : '');
  return [
    "default-src 'self'",
    `script-src 'self'${push(FIREBASE.script)}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${push(FIREBASE.connect)}`,
    `frame-src 'self'${plan.appOrigin ? ` ${plan.appOrigin}` : ''}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * `/console.json`, answered by Caddy from the plan: the addresses and environment the console
 * reads when it starts, so the same image's console runs in staging and in production.
 */
function consoleSettings(plan: ServerPlan): string[] {
  if (!plan.console) return [];
  const body = JSON.stringify(plan.console);
  if (body.includes('`')) throw new Error("The console's settings can't hold a backtick.");
  return [
    '\thandle /console.json {',
    '\t\theader Content-Type application/json',
    '\t\theader Cache-Control no-store',
    `\t\trespond \`${body}\` 200`,
    '\t}',
  ];
}

/**
 * The web app's own site (`APE_APP_URL`): its files, a single-page app or a page per route, which
 * call the API at the console's address. Its headers let the console show it in a preview frame,
 * and send sign-up's bot check (Turnstile) the page's origin as the referrer.
 */
function appSite(plan: ServerPlan): string[] {
  if (!plan.web || !plan.appOrigin) return [];
  return [
    '',
    `${plan.appOrigin} {`,
    ...(plan.tls === 'internal' ? ['\ttls internal'] : []),
    '\tencode zstd gzip',
    '\theader {',
    '\t\tStrict-Transport-Security "max-age=31536000"',
    '\t\tX-Content-Type-Options "nosniff"',
    '\t\tReferrer-Policy "strict-origin-when-cross-origin"',
    // shortcut: no script policy, since what the app loads (bot check, payments, uploads) varies by product; add one when a product's list is known.
    `\t\tContent-Security-Policy "frame-ancestors 'self' https://${plan.address}"`,
    '\t}',
    '\troot * /srv/app',
    '\ttry_files {path} {path}.html /index.html',
    '\tfile_server',
    '}',
  ];
}

/**
 * The API's paths, and the pages the packages declare (`pages`, checked by the API's own rules
 * before they reach the plan; a path with anything else in it is refused here too).
 */
export function apiPaths(plan: Pick<ServerPlan, 'pages'>): string {
  const pages = plan.pages ?? [];
  const bad = pages.find((path) => !/^(\/[a-z0-9][a-z0-9._~-]*)+(\/\*)?$/.test(path));
  if (bad !== undefined)
    throw new Error(`The page path ${JSON.stringify(bad)} can't go in the Caddyfile.`);
  return ['/v1/*', '/health', '/mcp', '/mcp/*', '/.well-known/*', ...pages].join(' ');
}

/** The admin console's files, a single-page app, with its security headers (`indent` tabs in). */
function consoleFiles(plan: ServerPlan, indent: string): string[] {
  return [
    '\theader {',
    '\t\tStrict-Transport-Security "max-age=31536000"',
    '\t\tX-Content-Type-Options "nosniff"',
    '\t\tX-Frame-Options "DENY"',
    '\t\tReferrer-Policy "same-origin"',
    `\t\tContent-Security-Policy "${consolePolicy(plan)}"`,
    '\t}',
    '\troot * /srv/admin',
    '\ttry_files {path} /index.html',
    '\tfile_server',
  ].map((line) => `${indent}${line}`);
}

/**
 * The admin console's paths when a package answers the root: each of its first parts (`/app`,
 * `/people`, the product's own screens) and everything under it. A part with anything else in it
 * is refused, as a page path is.
 */
export function consolePaths(parts: readonly string[]): string {
  const bad = parts.find((part) => !CONSOLE_PART.test(part));
  if (bad !== undefined)
    throw new Error(`The console path ${JSON.stringify(bad)} can't go in the Caddyfile.`);
  return parts.flatMap((part) => [`/${part}`, `/${part}/*`]).join(' ');
}

/**
 * The rest of the address. Without a package at the root, the admin console's files. With one,
 * the console's own paths go to its files and everything else (`/`, the site's pages, a path
 * nobody answers) to the API, which answers it with the package's page or its not found.
 */
function rest(plan: ServerPlan): string[] {
  if (!plan.root) return ['\thandle {', ...consoleFiles(plan, '\t'), '\t}'];
  return [
    `\t@console path ${consolePaths(plan.root.console)}`,
    '\thandle @console {',
    ...consoleFiles(plan, '\t'),
    '\t}',
    '\thandle {',
    `\t\treverse_proxy 127.0.0.1:${API_PORT}`,
    '\t}',
  ];
}

/**
 * `/srv/<name>/Caddyfile`: HTTPS for the address. The API's paths go to the API, which sets its
 * own security headers; everything else is the admin console's files, a single-page app, with the
 * same headers and its Content-Security-Policy, so the console and the API share one address. When
 * a package answers the root, only the console's own paths are its files and the rest goes to the
 * API. The web app, when the product has one, is its own site.
 */
export function caddyfile(plan: ServerPlan): string {
  const internal = plan.tls === 'internal';
  const how = internal
    ? "Caddy's own certificate authority, for an address only the server's network reaches"
    : "a certificate from Let's Encrypt, which Caddy renews";
  const routing = plan.root
    ? [
        "# The API's paths, / and every path the admin console doesn't use go to the API (a package",
        "# answers the root); the console's paths are its files. The web app, if any, is its own site.",
      ]
    : [
        "# The API's paths go to the API; the rest is the admin console's files. The web app, if any,",
        '# is its own site below.',
      ];
  return `${[
    `# ${plan.name}'s web server, from ape server setup. HTTPS for ${plan.address}:`,
    `# ${how}.`,
    ...routing,
    ...(internal ? ['{', '\tskip_install_trust', '}', ''] : []),
    `${plan.address} {`,
    ...(internal ? ['\ttls internal'] : []),
    '\tencode zstd gzip',
    `\t@api path ${apiPaths(plan)}`,
    '\thandle @api {',
    `\t\treverse_proxy 127.0.0.1:${API_PORT}`,
    '\t}',
    ...consoleSettings(plan),
    ...rest(plan),
    '}',
    ...appSite(plan),
  ].join('\n')}\n`;
}
