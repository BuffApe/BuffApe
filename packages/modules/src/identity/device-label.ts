/**
 * A sign-in device's label for "Your sign-in": its browser and its system, read from the
 * User-Agent the device sent. Names only (never a version), or null where it can't be told; the
 * screen says "Unknown" in the member's language.
 */

const BROWSERS: [RegExp, string][] = [
  [/\bEdgA?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\bChrome\/|\bCriOS\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

const SYSTEMS: [RegExp, string][] = [
  [/\biPhone|\biPad|\biPod|\bCFNetwork\//, 'iOS'],
  [/\bAndroid\b|\bokhttp\//, 'Android'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b|\bMacintosh\b|\bDarwin\//, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

const first = (agent: string, list: [RegExp, string][]) =>
  list.find(([pattern]) => pattern.test(agent))?.[1] ?? null;

export function deviceLabel(userAgent: string | null | undefined): {
  browser: string | null;
  system: string | null;
} {
  const agent = (userAgent ?? '').slice(0, 512);
  return { browser: first(agent, BROWSERS), system: first(agent, SYSTEMS) };
}
