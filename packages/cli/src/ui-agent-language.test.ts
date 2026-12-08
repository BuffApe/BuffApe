// The studio's agents answer a person in the language they read the studio in, while what tools
// and the studio read stays English: a plan written in Japanese, with English headings, reads and
// keeps its steps.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chat } from '@buffcore/contracts/workbench';
import { sendBody } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readChanges } from './commands/change-file.ts';
import { languageRule } from './commands/ui/chat/language.ts';
import { composePrompt } from './commands/ui/chat/prompt.ts';
import { readPlan } from './commands/ui/plan-files.ts';

const root = mkdtempSync(join(tmpdir(), 'ape-language-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

const chat = { agent: 'codex', work: 'planning', page: 'plan', messages: [] } as unknown as Chat;

describe("the agent's instructions", () => {
  it('carry the person’s language by name, and keep machine-read structure English', () => {
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    const prompt = composePrompt(chat, root, undefined, 'ja');
    expect(prompt).toContain('Answer the person in Japanese');
    expect(prompt).toContain('`## Steps`');
    expect(prompt).toContain('front matter keys');
    expect(composePrompt(chat, root, undefined, 'zh-CN')).toContain('in Simplified Chinese');
    expect(composePrompt(chat, root, undefined, 'pt-BR')).toContain('in Brazilian Portuguese');
  });

  it('say nothing of language for English or an unknown locale', () => {
    vi.stubEnv('LC_ALL', 'en_US.UTF-8');
    expect(composePrompt(chat, root)).not.toContain('Answer the person');
    expect(composePrompt(chat, root, undefined, 'en-GB')).not.toContain('Answer the person');
    expect(languageRule(undefined)).toBe('');
  });

  it("write the rule in the instructions' own language", () => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    expect(composePrompt(chat, root, undefined, 'ru')).toContain('Responde a la persona en ruso');
  });

  it('take the locale from the studio send, and refuse one that is not a language tag', () => {
    expect(sendBody.parse({ text: 'hola', locale: 'pt-BR' }).locale).toBe('pt-BR');
    expect(sendBody.safeParse({ text: 'x', locale: 'ja; rm -rf' }).success).toBe(false);
  });
});

describe('a plan written in Japanese', () => {
  it('reads with its English headings and saves its Japanese steps', async () => {
    const file = join(root, 'plan', 'changes', 'C-001-yoyaku.md');
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(
      file,
      `---
id: C-001
title: 予約フォーム
milestone: 最初のマイルストーン
type: feature
touches:
  modules: [bookings]
  screens: [booking-form]
doneWhen: [pnpm verify]
---
お客様が電話から予約できるようにします。

## Steps
1. **フォーム**を開く
2. 予約を保存する
## Notes
- これは手順ではありません
`,
    );
    const { changes, problems } = await readChanges(root);
    expect(problems).toEqual([]);
    expect(changes[0]).toMatchObject({ id: 'C-001', title: '予約フォーム' });
    expect(changes[0]?.body).toContain('お客様が電話から予約できるようにします。');
    const plan = await readPlan(root);
    expect(plan.changes[0]).toMatchObject({
      file: 'plan/changes/C-001-yoyaku.md',
      steps: ['フォームを開く', '予約を保存する'],
      done: ['pnpm verify'],
    });
  });
});
