// Development-only, one-way discovery. No actions, records or credentials cross this bridge.
import type { T } from '@buffcore/i18n';
import type { PrototypeHomeState, PrototypePlay, PrototypePreviewData } from './home-types.ts';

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

export { prototypeStudioOrigin };

export function prototypeNavigation(search: string) {
  const query = new URLSearchParams(search);
  const navigation = query.get('apeNav');
  return navigation && /^[a-f0-9-]{36}$/.test(navigation) ? navigation : undefined;
}

export function prototypeJourney(
  search: string,
  journeys: readonly { key: string; steps: readonly unknown[] }[],
) {
  const query = new URLSearchParams(search);
  const key = query.get('journey');
  const journey = journeys.find((entry) => entry.key === key);
  if (!journey?.steps.length) return;
  const asked = studioPreview(search) ? query.get('step') : null;
  const step = asked && /^\d{1,3}$/.test(asked) ? Number(asked) : 0;
  return { key: journey.key, step: step < journey.steps.length ? step : 0 };
}

export const previewData = ['full', 'empty', 'loading', 'error'] as const;

export function previewSeed<State extends string>(
  states: readonly PrototypeHomeState<State>[],
  mapped: Partial<Record<PrototypePreviewData, State>> | undefined,
  choice: PrototypePreviewData,
): State | undefined {
  const key = mapped?.[choice] ?? choice;
  return states.find((state) => state.key === key)?.key;
}

export function studioPreview(search: string): boolean {
  const query = new URLSearchParams(search);
  return (
    query.get('studioPreview') === '1' &&
    query.get('embed') === '1' &&
    !!prototypeNavigation(search)
  );
}

/** The studio's own limits (admin-shell's prototype-bridge.ts holds the same two numbers). */
export const PROTOTYPE_JOURNEYS = 128;
export const PROTOTYPE_REPLY = 65_536;
const journeyKey = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;

/**
 * The ready reply. A journey that breaks a rule is left out and named in `left`, past the journey
 * limit the rest are counted in `cut`; the others still play. In development the cause is warned.
 * An ordinary reply is far below PROTOTYPE_REPLY. 128 journeys at their widest plain-text size are
 * about 63,000 characters, but JSON escaping can grow a title of quotes or control characters past
 * it: the studio then refuses the reply whole and says its length.
 */
export function readyMessage(
  navigation: string,
  journeys: readonly { key: string; title: string; role?: string; steps: readonly unknown[] }[],
  t: T,
  document: string,
  preview?: readonly PrototypePreviewData[],
  stepCaption?: PrototypePlay & { text: string },
): string {
  const keys = new Set<string>();
  const entries: { key: string; title: string; steps: number; role?: string }[] = [];
  const left: { reason: 'key' | 'duplicate' | 'title' | 'steps'; key?: string }[] = [];
  let cut = 0;
  for (const journey of journeys.filter((entry) => entry.steps.length > 0)) {
    const title = t(journey.title);
    const reason = !journeyKey.test(journey.key)
      ? 'key'
      : keys.has(journey.key)
        ? 'duplicate'
        : !title.trim() || title.length > 240
          ? 'title'
          : journey.steps.length > 1000
            ? 'steps'
            : undefined;
    if (reason) {
      left.push({ reason, ...(reason === 'key' ? {} : { key: journey.key }) });
      continue;
    }
    keys.add(journey.key);
    if (entries.length >= PROTOTYPE_JOURNEYS) {
      cut++;
      continue;
    }
    entries.push({
      key: journey.key,
      title,
      steps: journey.steps.length,
      ...(preview && journey.role ? { role: t(journey.role).trim().slice(0, 120) } : {}),
    });
  }
  const reply = {
    type: 'ape:prototype:reply',
    version: 2,
    navigation,
    document,
    journeys: entries,
    ...(cut ? { cut } : {}),
    ...(left.length ? { left: left.slice(0, 16) } : {}),
    ...(preview ? { preview } : {}),
  };
  if (stepCaption) {
    const withCaption = JSON.stringify({ ...reply, stepCaption });
    if (withCaption.length <= PROTOTYPE_REPLY)
      return warned(withCaption, left, cut, entries.length);
  }
  return warned(JSON.stringify(reply), left, cut, entries.length);
}

function warned(
  message: string,
  left: readonly { reason: string; key?: string }[],
  cut: number,
  count: number,
) {
  if (process.env.NODE_ENV === 'production') return message;
  const causes = [
    ...left.map((item) => `${item.key ? `journey '${item.key}'` : 'a journey'} (${item.reason})`),
    ...(cut ? [`${cut} past the studio's limit of ${PROTOTYPE_JOURNEYS} journeys`] : []),
  ];
  if (causes.length)
    console.warn(`Prototype home: left out of the studio's preview: ${causes.join('; ')}.`);
  // An older studio refuses more than 32 journeys, more than 16,384 characters, and the `left`
  // and `cut` fields, without a word: it needs the same release as this app.
  const older = [
    ...(count > 32 ? [`${count} journeys (an older studio shows up to 32)`] : []),
    ...(message.length > 16_384
      ? [`${message.length} characters (an older studio reads up to 16,384)`]
      : []),
    ...(left.length || cut ? ['the left and cut fields (an older studio refuses them)'] : []),
  ];
  if (older.length)
    console.warn(
      `Prototype home: an older studio will not play this reply: ${older.join('; ')}. Upgrade @buffcore/app-shell and @buffcore/admin-shell together.`,
    );
  return message;
}
