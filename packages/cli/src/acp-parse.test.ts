import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACP_CODES } from './commands/ui/chat/acp/lines.ts';
import { en } from './commands/ui/chat/acp.en.ts';
import { es } from './commands/ui/chat/acp.es.ts';
import { acpNotice, parseAcpLine } from './commands/ui/chat/parse-acp.ts';

afterEach(() => vi.unstubAllEnvs());

describe('parseAcpLine', () => {
  it('turns every bridge line into chat events', () => {
    expect(parseAcpLine('{"text":"Hi"}')).toEqual([{ kind: 'text', text: 'Hi' }]);
    expect(
      parseAcpLine('{"tool":{"id":"t1","name":"Read a","verb":"read","targets":["a.ts"]}}'),
    ).toEqual([
      { kind: 'tool', id: 't1', name: 'Read a', verb: 'read', targets: ['a.ts'], target: 'a.ts' },
    ]);
    expect(parseAcpLine('{"file":"a.ts"}')).toEqual([{ kind: 'file', path: 'a.ts' }]);
    expect(parseAcpLine('{"refused":"t1"}')).toEqual([{ kind: 'refused', id: 't1' }]);
    expect(parseAcpLine('{"done":{"session":"s1"}}')).toEqual([{ kind: 'done', session: 's1' }]);
    expect(parseAcpLine('{"notice":"noImages"}')).toEqual([]);
  });

  it('turns a failure into a sentence, signed out marked', () => {
    vi.stubEnv('LC_ALL', '');
    vi.stubEnv('LC_MESSAGES', '');
    vi.stubEnv('LANG', 'en_US.UTF-8');
    expect(parseAcpLine('{"fail":"signedOut"}')).toEqual([
      { kind: 'error', message: en['acp.signedOut'], signedOut: true },
    ]);
    expect(parseAcpLine('{"fail":"crashed"}')).toEqual([
      { kind: 'error', message: en['acp.crashed'] },
    ]);
    for (const code of ACP_CODES) {
      const [event] = parseAcpLine(JSON.stringify({ fail: code }));
      expect(event).toMatchObject({ kind: 'error', message: en[`acp.${code}`] });
    }
    expect(acpNotice('{"notice":"noImages"}')).toBe(en['acp.noImages']);
  });

  it('speaks the studio language', () => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    expect(parseAcpLine('{"fail":"old"}')).toEqual([{ kind: 'error', message: es['acp.old'] }]);
    expect(acpNotice('{"notice":"noImages"}')).toBe(es['acp.noImages']);
  });

  it('ignores malformed lines and unknown codes', () => {
    for (const line of [
      '',
      'not json',
      '[]',
      '"text"',
      '{"tool":{"name":"x"}}',
      '{"fail":"Some agent words"}',
      '{"notice":"elsewhere"}',
      '{"other":1}',
    ])
      expect(parseAcpLine(line)).toEqual([]);
    expect(acpNotice('{"fail":"old"}')).toBeUndefined();
  });
});
