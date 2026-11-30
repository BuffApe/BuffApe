import { describe, expect, it } from 'vitest';
import { createMcpClient, isRedirectUri, revokeMcpClient } from './connect-clients.ts';

describe('MCP clients', () => {
  it('sends a client back over https, or over http only on this computer', () => {
    for (const uri of [
      'https://claude.ai/api/mcp/auth_callback',
      'http://localhost:33418/callback',
      'http://127.0.0.1:6274/oauth/callback',
      'http://[::1]/callback',
    ])
      expect(isRedirectUri(uri)).toBe(true);
    for (const uri of [
      'http://claude.example/callback',
      'https://claude.ai/cb#fragment',
      'https://user:pass@claude.example/cb',
      'com.example.app:/callback',
      'javascript:alert(1)',
      'not a url',
    ])
      expect(isRedirectUri(uri)).toBe(false);
  });

  it('registers with a name and one to ten redirect URLs, never replaying the secret', () => {
    const body = createMcpClient.body;
    expect(body.parse({ name: ' Claude ', redirectUris: ['https://claude.ai/cb'] })).toEqual({
      name: 'Claude',
      redirectUris: ['https://claude.ai/cb'],
      audience: 'operators',
    });
    // For members only when asked (the user door), and nobody else.
    const members = { name: 'Claude', redirectUris: ['https://claude.ai/cb'], audience: 'members' };
    expect(body.parse(members).audience).toBe('members');
    expect(body.safeParse({ ...members, audience: 'everyone' }).success).toBe(false);
    expect(body.safeParse({ name: 'Claude', redirectUris: [] }).success).toBe(false);
    expect(body.safeParse({ name: '', redirectUris: ['https://claude.ai/cb'] }).success).toBe(
      false,
    );
    expect(createMcpClient.noReplay).toBe(true);
    // Registering and revoking are an Owner's, always a person's, and never offered to machines.
    for (const r of [createMcpClient, revokeMcpClient]) {
      expect(r.roles).toEqual(['owner']);
      expect(r.action).toEqual({ risk: 'high', alwaysHuman: true });
      expect(r).not.toHaveProperty('mcp');
    }
  });
});
