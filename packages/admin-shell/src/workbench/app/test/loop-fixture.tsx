import type { Chat, NewChat, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { coreCatalog } from '@buffcore/i18n/core';
import { I18nProvider } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { workbenchCatalog } from '../../catalog.ts';
import { studioCatalog } from '../../studio/i18n/index.ts';

export const at = '2026-11-03T12:00:00.000Z';
const commit = 'a'.repeat(40);
const version = (version: number) => ({
  version,
  commit,
  at,
  report: 'report',
  data: 'data',
  design: 'design',
  why: 'Draft',
});

export function loopFacts(): StudioState {
  return {
    product: { name: 'Loop product', branch: 'change/C-001' },
    agents: {
      file: { default: 'claude', work: { coding: 'codex' }, level: 'guide' },
      found: [
        { id: 'claude', state: 'ready' },
        { id: 'codex', state: 'ready' },
        { id: 'opencode', state: 'signin' },
      ],
    },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    seeds: ['empty'],
    runs: { verify: { state: 'passed', output: 'Checks passed' } },
    chats: [],
    plan: {
      themeFingerprint: 'card-fingerprint',
      structure: {
        rows: [{ section: 'Home', screen: '/', who: 'member', place: 'app', main: true }],
        notes: ['Phone: tabs; wider: rail.'],
      },
      unsaved: [],
      brief: {
        kind: 'b2b',
        sections: {
          'The idea': 'Write notes',
          'Who it is for': 'Teams',
          'Must do': '- Write',
          'How it earns': 'Subscription',
        },
      },
      milestones: [{ name: 'First', changes: ['C-001'] }],
      changes: [
        {
          id: 'C-001',
          title: 'Notes',
          milestone: 'First',
          type: 'feature',
          dependsOn: [],
          touches: ['notes'],
          branch: 'change/C-001',
          state: 'started',
        },
      ],
      journeys: [
        { role: 'Member', where: 'app', names: ['Write a note', 'Read a note'] },
        { role: 'Owner', where: 'console', names: ['Review notes'] },
      ],
      brand: {
        kind: 'brand',
        signatures: [
          { by: 'owner@example.test', at, commit, fingerprint: `neutral:${'1'.repeat(64)}` },
        ],
      },
    },
    versions: [
      {
        change: 'C-001',
        versions: [version(1), version(2)],
        approved: {
          version: 2,
          approval: {
            kind: 'prototype',
            signatures: [
              { by: 'owner@example.test', at, commit, fingerprint: 'report:data:design' },
            ],
          },
        },
      },
    ],
    work: {
      worktrees: [
        {
          change: 'C-001',
          branch: 'change/C-001',
          path: '.ape/worktrees/C-001',
          ahead: 1,
          behind: 0,
          dirty: 0,
          merge: 'clean',
        },
      ],
      clashes: [],
      merging: null,
    },
  };
}

export function LoopLocale({ children, locale = 'en' }: { children: ReactNode; locale?: string }) {
  return (
    <I18nProvider
      translator={createI18n({
        catalogs: [coreCatalog, adminCatalog, workbenchCatalog, studioCatalog],
        locale,
      })}
    >
      {children}
    </I18nProvider>
  );
}

export function loopApi(initial = loopFacts(), listChats = true) {
  const chats = new Map<string, Chat>();
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path === '/api/studio') return Response.json(initial);
    if (path === '/api/chats') {
      const chat: Chat = {
        ...(body as NewChat),
        id: `chat-${chats.size}`,
        title: body.page,
        agent: 'claude',
        state: 'idle',
        messages: [],
      };
      chats.set(chat.id, chat);
      if (listChats)
        initial.chats?.push({
          id: chat.id,
          title: chat.page,
          agent: chat.agent,
          state: chat.state,
          ...(chat.change ? { change: chat.change } : {}),
        });
      return Response.json(chat);
    }
    const chat = chats.get(path.split('/')[3] ?? '');
    if (chat && path.endsWith('/send')) {
      chat.messages.push({ from: 'you', text: body.text, at });
      return Response.json({ ok: true });
    }
    if (chat) return Response.json(chat);
    return Response.json({}, { status: 404 });
  });
  return { fetch, chats, initial };
}
