import { type CoreEnv, productionSetup } from '@buffcore/config';

/**
 * The security headers on every API response (PRIVACY_SECURITY.md): no sniffing a response's
 * type, never framed, no referrer from what the API serves, and HTTPS only once a browser has seen
 * production. A route may set its own `content-security-policy` (an upload's file does).
 */
export function securityHeaders(env: Pick<CoreEnv, 'APE_ENV'>): Record<string, string> {
  return {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'content-security-policy': "frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
    // Only production: on a developer's https://localhost it would hold for a year.
    ...(productionSetup(env.APE_ENV) ? { 'strict-transport-security': 'max-age=31536000' } : {}),
  };
}
