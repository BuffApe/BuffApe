// Test-only: a product with `automation` on and both of BuffCore's purposes (drafted replies and the
// weekly summary) answered by recorded fixtures, its support playbook in a temporary folder, and
// made-up people: an English and a Spanish Owner, and a Spanish member in an account of their own.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineProduct, type Feature } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import type { Actor, App } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import type { AiConfig } from '../../ai/config.ts';
import { closeAuth } from '../../identity/auth.ts';
import { Account, AccountMember, Operator, User } from '../../identity/entities.ts';
import { buffcoreModules } from '../../index.ts';

export const ARI = { id: uuidv7(), email: 'ari@example.test', name: 'Ari Made-up' };
export const BEA = { id: uuidv7(), email: 'bea@example.test', name: 'Bea Made-up' };
export const BO = { id: uuidv7(), email: 'bo@example.test', name: 'Bo Made-up', account: uuidv7() };

export const ariActor: Actor = { kind: 'operator', id: ARI.id, roles: ['owner'] };
export const ari = actAs(ariActor);
export const bea = actAs({ kind: 'operator', id: BEA.id, roles: ['owner'], locale: 'es' });
/** Bo, reporting from the app in Spanish. */
export const bo = actAs({ kind: 'member', id: BO.id, accountIds: [BO.account], locale: 'es' });

/** The support playbook's rule the fixture's reply cites. */
export const RULE = { playbook: 'Support', text: 'Reply in the member’s language.' };
export const REPLY_ES = 'Hola:\n\nGracias por avisarnos. Ya lo estamos revisando.\n\nUn saludo';
export const PAGE = {
  en: ['A steady week: two reports and one flag, all handled.', 'Nothing waits for you.'],
  es: ['Una semana tranquila: dos informes y un aviso, todo atendido.', 'Nada te espera.'],
};

const profile = {
  runtime: 'direct',
  candidates: [{ provider: 'anthropic', model: 'claude-haiku-5-5' }],
  instructions: 'v1',
  limits: { maxOutputTokens: 800, timeoutMs: 5000 },
} as const;

/** The classes, profiles and recorded answers: `support` receives reports' words, `internal` nothing. */
const ai: AiConfig = {
  classes: {
    support: { providers: ['anthropic'], receives: ['content'] },
    internal: { providers: ['anthropic'] },
  },
  profiles: { 'support.draft_reply': profile, 'ops.weekly_summary': profile },
  prices: { 'claude-haiku-5-5': { input: 1, output: 5 } },
  fixtures: {
    'support.draft_reply': [
      // A question the playbook leaves to a person.
      { when: { category: 'question' }, output: { reply: null, rule: null } },
      { output: { reply: REPLY_ES, rule: RULE }, usage: { inputTokens: 400, outputTokens: 60 } },
    ],
    'ops.weekly_summary': [
      { when: { language: 'es' }, output: { paragraphs: PAGE.es } },
      { output: { paragraphs: PAGE.en }, usage: { inputTokens: 300, outputTokens: 80 } },
    ],
  },
};

export interface OfficeOptions {
  /** The draft reply's class: `support` receives what reports hold, `internal` doesn't. */
  replyClass?: 'support' | 'internal';
  features?: Feature[];
}

/** The app, with a temporary playbooks folder; `close()` removes both. */
export async function office(options: OfficeOptions = {}): Promise<TestApp> {
  const playbooks = await mkdtemp(join(tmpdir(), 'buffcore-office-'));
  await writeFile(
    join(playbooks, 'support.md'),
    `# Support\n\n- ${RULE.text}\n- Never promise a date.\n`,
  );
  const product = defineProduct({
    name: 'office',
    buffcore: '0.6.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    // `safety`: the `worry` category lands as a flag.
    features: ['ai', 'automation', 'safety', ...(options.features ?? [])],
  });
  const t = await createTestApp({
    modules: [
      ...buffcoreModules(product, {
        ai,
        automation: {
          classes: {
            'ops.weekly_summary': 'internal',
            'support.draft_reply': options.replyClass ?? 'support',
          },
          playbooksDir: playbooks,
        },
        inbox: {
          reports: {
            problem: { as: 'report' },
            question: { as: 'report' },
            worry: { as: 'flag', severity: 'high' },
          },
        },
      }),
    ],
    product,
    env: { APE_ADMIN_URL: 'https://console.example.test' },
  });
  await seedPeople(t.app);
  return {
    ...t,
    async close() {
      await closeAuth(t.app);
      await t.close();
      await rm(playbooks, { recursive: true, force: true });
    },
  };
}

async function seedPeople(app: App): Promise<void> {
  const em = app.orm.em.fork();
  const now = new Date();
  const person = (p: { id: string; email: string; name: string }, locale: string) =>
    em.create(User, { ...p, emailVerified: true, locale, createdAt: now, updatedAt: now });
  person(ARI, 'en');
  person(BEA, 'es');
  person(BO, 'es');
  em.create(Operator, { userId: ARI.id, roles: ['owner'] });
  em.create(Operator, { userId: BEA.id, roles: ['owner'] });
  em.create(Account, { id: BO.account, displayId: 'A-BO0001', kind: 'default' });
  em.create(AccountMember, {
    accountId: BO.account,
    userId: BO.id,
    role: 'owner',
    isPrimary: true,
  });
  await em.flush();
}
