import { expect, it } from 'vitest';
import { newLaunchId, scrubLaunchIds } from './commands/ui/chat/launch-ids.ts';

it('scrubs every id the generator makes, including inside longer tokens', () => {
  const ids = [newLaunchId(), newLaunchId()];
  expect(ids[0]).toMatch(/^ape-[a-f0-9]{32}$/);
  expect(ids[0]).not.toBe(ids[1]);
  for (const id of ids) expect(scrubLaunchIds(`x${id}y${id}`)).toBe('xlaunchidylaunchid');
});

it.each(['', 'ordinary text', '0123456789abcdef0123456789abcdef', '{ "text": "a\\nb" }'])(
  'preserves text without a launch id: %j',
  (text) => expect(scrubLaunchIds(text)).toBe(text),
);

it('decodes JSON strings, keys, nested escapes and SSE text before replacing historical ids', () => {
  const hex = 'faded1234567890abcdef1234567890a';
  const token = `xTURN=${hex.toUpperCase()}y`;
  const escaped = token.replace('TURN=', '\\u0054URN=');
  const json = JSON.stringify({ [escaped]: { text: JSON.stringify({ text: escaped }) } });
  const result = JSON.parse(scrubLaunchIds(json));
  expect(result).toEqual({ xlaunchidy: { text: '{"text":"xlaunchidy"}' } });
  expect(scrubLaunchIds(`event: message\ndata: ${json}\n\n`)).not.toMatch(new RegExp(hex, 'i'));
});

it('is idempotent and leaves no escaped representation of an issued secret', () => {
  const id = newLaunchId();
  const escaped = [...id]
    .map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('');
  for (const text of [escaped, JSON.stringify({ text: escaped }), JSON.stringify({ text: id })]) {
    const clean = scrubLaunchIds(text);
    expect(clean).toContain('launchid');
    expect(clean).not.toContain(id);
    expect(clean).not.toContain(escaped);
    expect(scrubLaunchIds(clean)).toBe(clean);
  }
});
