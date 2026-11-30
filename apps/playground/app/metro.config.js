const fs = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

/* Launch value -> trust (identical in the runtime and both standalone Metro configs).
 * http(s) + canonical IPv4 / bracketed IPv6 / lower-case ASCII DNS labels + optional port -> origin.
 * Labels: 1-63 letters/digits/hyphens, no edge hyphen or trailing dot; IDNs must be xn-- names.
 * Port: 1-65535; URL.origin must equal INPUT (explicit default/zero-padded ports and IP aliases refused).
 * The local studio binds and redirects to 127.0.0.1: normalize localhost only, same scheme/port.
 * Any other shape, non-string, or >2048 characters -> no handshake / no ancestor grant.
 * In particular: no wildcard, escapes, userinfo, path/slash, query, fragment or whitespace.
 * Metro runs before the ESM/TypeScript runtime is available; origin-validation.test pins copies.
 */
function prototypeStudioOrigin(value = process.env.EXPO_PUBLIC_STUDIO_ORIGIN) {
  if (typeof value !== 'string' || value.length > 2048) return;
  const parts = /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(value);
  if (!parts) return;
  const host = parts[2];
  const port = parts[3];
  if (!host || (port !== undefined && (Number(port) < 1 || Number(port) > 65535))) return;
  if (
    !host.startsWith('[') &&
    !host.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return;
  try {
    const origin = new URL(value);
    if (origin.origin !== value) return;
    if (origin.hostname === 'localhost') origin.hostname = '127.0.0.1';
    return origin.origin;
  } catch {
    return;
  }
}
const prototypeOrigin = prototypeStudioOrigin(process.env.EXPO_PUBLIC_STUDIO_ORIGIN);
process.env.EXPO_PUBLIC_STUDIO_ORIGIN = prototypeOrigin ?? '';

/* Path spelling -> served page / frame-ancestors
 * /prototype, trailing/repeated slashes, encoded slash, /index, .html -> home candidate:
 *   with apeNav -> exact studio origin (or 'none'); without -> previous console headers.
 * Dot segments, bad escapes, non-origin-form requests, ambiguous /prototype suffix/case -> rejected 400 / 'none'.
 * Other unknown paths (including residual escapes) -> normal response / 'none'.
 * /, /_scene, assets without apeNav -> their existing response / previous headers.
 * Expo Router's route regex is case-sensitive (getStateFromPath-forks.configRegExp); never fold case.
 */
function prototypeRoute(request) {
  if (
    typeof request !== 'string' ||
    request.length > 8192 ||
    !request.startsWith('/') ||
    /[\s\\]/.test(request) ||
    [...request].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  )
    return { page: 'invalid' };
  const split = request.indexOf('?');
  const rawPath = split < 0 ? request : request.slice(0, split);
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { page: 'invalid' };
  }
  if (
    decoded.includes('\\') ||
    [...decoded].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
    decoded.split('/').some((part) => part === '.' || part === '..')
  )
    return { page: 'invalid' };
  const pathname = decoded.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  const studio = new URLSearchParams(split < 0 ? '' : request.slice(split + 1)).has('apeNav');
  if (['/prototype', '/prototype/index', '/prototype.html'].includes(pathname))
    return { page: 'home', studio };
  if (/^\/prototype(?:$|[/.;%#?])/i.test(pathname)) return { page: 'invalid' };
  if (
    !studio &&
    !/[%;#?]/.test(pathname) &&
    (['/', '/_scene'].includes(pathname) ||
      /^\/(?:_expo|assets|node_modules)\//.test(pathname) ||
      /\.(?:js|mjs|json|map|png|svg|ico|woff2?|ttf)$/.test(pathname))
  )
    return { page: 'other' };
  return { page: 'unknown' };
}

/**
 * One copy of each, whichever package imports it. pnpm keeps a copy per set of peer versions
 * (the shared packages test against a newer React than Expo's), and React, React Native and
 * Unistyles break when two copies load.
 */
const SINGLETONS = [
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'react-native-unistyles',
  'react-native-svg',
];
const fromApp = path.join(__dirname, 'package.json');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const single = SINGLETONS.some(
    (name) => moduleName === name || moduleName.startsWith(`${name}/`),
  );
  return context.resolveRequest(
    single ? { ...context, originModulePath: fromApp } : context,
    moduleName,
    platform,
  );
};

/**
 * When BuffCore is linked (`ape link`), its packages live outside this repository: watch the
 * BuffCore checkout too, so a change there reloads the app.
 */
const shell = fs.realpathSync(path.join(__dirname, 'node_modules', '@buffcore', 'app-shell'));
const buffcoreRoot = path.resolve(shell, '..', '..');
const repoRoot = path.resolve(__dirname, '..', '..', '..');
if (!buffcoreRoot.startsWith(repoRoot))
  config.watchFolders = [...(config.watchFolders ?? []), buffcoreRoot];

/**
 * The playground's prototype scenes and design system, which the app bundles from outside its own
 * folder. Watched, so an edit there reloads the scene pages without a restart (as in a product,
 * whose `prototype/`, `design/` and `content/` folders its Metro config watches).
 */
config.watchFolders = [
  ...(config.watchFolders ?? []),
  ...['prototype', 'design'].map((name) => path.resolve(__dirname, '..', name)),
];

// Scope generated directories to the workspaces Metro watches.
const blocked = [].concat(config.resolver.blockList ?? []);
const roots = [repoRoot, __dirname, ...config.watchFolders].flatMap((folder) => {
  const root = path.resolve(folder);
  return [root, path.toNamespacedPath(root)];
});
const rootPatterns = [...new Set(roots)].map((root) =>
  root
    .replace(/[\\/]$/, '')
    .split(path.sep)
    .map((part) => part.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'))
    .join(/[\\/]/.source),
);
const generated = /[\\/](?:[^\\/]+[\\/])*(?:coverage|\.ape)(?:[\\/]|$)/;
config.resolver.blockList = [
  ...blocked,
  new RegExp(`^(?:${rootPatterns.join('|')})${generated.source}`, blocked[0]?.flags),
];

/**
 * No compression in development. Expo's dev server compresses bundles for any browser that asks;
 * on Windows a product's 11 MB web bundle then took one to three minutes instead of two seconds
 * (a tutoring app's walkthrough timed out on it). The decision is made when the response starts, so
 * dropping the request's Accept-Encoding here is enough.
 */
const enhance = config.server?.enhanceMiddleware;
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, server) => {
    const inner = enhance ? enhance(middleware, server) : middleware;
    return (req, res, next) => {
      const route = prototypeRoute(req.url);
      if (route.page !== 'other' && !(route.page === 'home' && !route.studio)) {
        res.setHeader(
          'Content-Security-Policy',
          route.page === 'home' && prototypeOrigin
            ? `frame-ancestors ${prototypeOrigin}`
            : "frame-ancestors 'none'",
        );
        if (route.page === 'home' && prototypeOrigin) res.removeHeader('X-Frame-Options');
      }
      if (route.page === 'invalid') {
        res.statusCode = 400;
        res.end();
        return;
      }
      delete req.headers['accept-encoding'];
      return inner(req, res, next);
    };
  },
};

module.exports = config;
