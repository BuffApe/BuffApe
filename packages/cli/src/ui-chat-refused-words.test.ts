import { resolve } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { describe, expect, it, vi } from 'vitest';
import { en } from './commands/ui/chat/prompt.en.ts';
import { es } from './commands/ui/chat/prompt.es.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';

// F95: the agent is told a call this step does not allow is refused, never held for approval.
const sentence = (text: string, start: string) => {
  const from = text.indexOf(start);
  expect(from).toBeGreaterThanOrEqual(0);
  return text.slice(from).split(/(?<=\.)\s/)[0] as string;
};

describe('words for a refused call', () => {
  it('say refused, not held or approval, in English and Spanish', () => {
    const refused = [
      sentence(en['chat.boundaries'], 'A call this step does not allow'),
      sentence(en['chat.codingCommands'], 'Other pnpm, npx'),
    ];
    const rechazadas = [
      sentence(es['chat.boundaries'], 'Una llamada que este paso no permite'),
      sentence(es['chat.codingCommands'], 'Los demás comandos'),
    ];
    for (const text of refused) {
      expect(text).toMatch(/refused in this step/);
      expect(text).not.toMatch(/held|approv|wait/i);
    }
    for (const text of rechazadas) {
      expect(text).toMatch(/rechaza[n]? en este paso/);
      expect(text).not.toMatch(/aprob|espera|retenid/i);
    }
  });

  it('reach the agent in the composed prompt', () => {
    vi.stubEnv('LC_ALL', 'en');
    const chat = { agent: 'claude', work: 'loop', page: 'brief', messages: [] } as unknown as Chat;
    const prompt = composePrompt(chat, resolve('.'));
    expect(prompt).toContain('refused in this step');
    vi.unstubAllEnvs();
  });
});
