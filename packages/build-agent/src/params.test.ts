import { describe, expect, it } from 'vitest';
import { decodeParams, encodeParams, folderOf, parseParams } from './params.ts';

describe('the parameters', () => {
  it('takes a full job, with its defaults', () => {
    expect(parseParams({ engine: 'simulator' })).toEqual({
      engine: 'simulator',
      app: '.',
      env: {},
      secrets: {},
    });
    const job = {
      engine: 'eas-local',
      app: './apps/mobile/',
      profile: 'testflight-production',
      env: { EXPO_PUBLIC_API_URL: 'https://api.example.test' },
      secrets: { EXPO_TOKEN: 'x' },
      buildNumber: '1.2.3',
      commit: 'abcdef0',
    };
    expect(decodeParams(encodeParams(job as never))).toEqual({ ...job, app: 'apps/mobile' });
  });

  it('refuses an app folder outside the archive', () => {
    for (const app of ['../x', 'apps/../../x', '/abs', 'a\\b', 'a b', 'C:/x', 7, 'x'.repeat(201)])
      expect(() => folderOf(app), String(app)).toThrow(/folder inside the archive/);
    expect(folderOf('apps//mobile/.')).toBe('apps/mobile');
  });

  it('refuses a bad engine, profile, variable, build number or commit', () => {
    const refused: [unknown, RegExp][] = [
      [null, /JSON object/],
      [{ engine: 'cloud' }, /engine must be eas-local or simulator/],
      [{ engine: 'eas-local', profile: '-rm' }, /profile isn't valid/],
      [{ engine: 'eas-local', profile: 'a;b' }, /profile isn't valid/],
      [{ engine: 'simulator', profile: 'preview' }, /profile is for the eas-local engine/],
      [{ engine: 'simulator', env: [] }, /env must be an object/],
      [{ engine: 'simulator', env: { 'A-B': 'x' } }, /A-B isn't a variable name/],
      [{ engine: 'simulator', secrets: { A: 1 } }, /value must be a string/],
      [{ engine: 'simulator', env: { A: 'x' }, secrets: { A: 'y' } }, /Both plain and secret: A/],
      [{ engine: 'simulator', buildNumber: '1a' }, /buildNumber isn't valid/],
      [{ engine: 'simulator', commit: 'HEAD' }, /commit isn't valid/],
      [{ engine: 'simulator', shell: 'rm -rf /' }, /Unknown parameters: shell/],
    ];
    for (const [input, message] of refused) expect(() => parseParams(input)).toThrow(message);
    const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`V${i}`, '']));
    expect(() => parseParams({ engine: 'simulator', env: many })).toThrow(/At most 64/);
  });

  it('refuses a header that is missing, too large or not JSON', () => {
    expect(() => decodeParams(undefined)).toThrow(/x-build-job header/);
    expect(() => decodeParams('not json')).toThrow(/base64url JSON/);
    const big = encodeParams({ engine: 'simulator', env: { A: 'x'.repeat(17_000) } });
    expect(() => decodeParams(big)).toThrow(expect.objectContaining({ status: 413 }));
  });
});
