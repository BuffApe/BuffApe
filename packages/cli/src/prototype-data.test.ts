// The data model a prototype's sample data implies, and what changed against a commit's.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readModel } from './commands/prototype/data.ts';
import { inferModel, modelChanges } from './commands/prototype/data-model.ts';

const notes = [
  {
    id: 'n1',
    title: 'Groceries',
    createdAt: '2026-10-09T17:42:00.000Z',
    accountId: 'a1',
    pinned: true,
  },
  { id: 'n2', title: 'Dentist', createdAt: '2026-10-08T14:05:00.000Z', accountId: 'a2', due: null },
];
const accounts = [
  {
    id: 'a1',
    displayId: 'AC-4K7Q2M', // a short ID for people, not a link
    name: 'Ana',
    born: '1990-04-02',
    tagIds: ['t1'],
    profile: {},
    homeTownId: null,
  },
];

describe('the data model', () => {
  const model = inferModel({
    'prototype/data/notes.ts': {
      notes,
      tip: 'Write one thing down',
      languages: [{ label: 'English' }], // no ids: a view's list, not records
      expiresIn: () => '',
    },
    'prototype/data/accounts.ts': { accounts, empty: [] },
  });

  it('finds each list of records with an id, its fields typed from the values', () => {
    expect(model.records.map((r) => [r.name, r.file, r.rows.length])).toEqual([
      ['accounts', 'prototype/data/accounts.ts', 1],
      ['notes', 'prototype/data/notes.ts', 2],
    ]);
    expect(model.records[1]?.fields).toEqual([
      { name: 'id', type: 'text', required: true, example: 'n1' },
      { name: 'title', type: 'text', required: true, example: 'Groceries' },
      { name: 'createdAt', type: 'datetime', required: true, example: '2026-10-09T17:42:00.000Z' },
      { name: 'accountId', type: 'text', required: true, example: 'a1' },
      { name: 'pinned', type: 'boolean', required: false, example: true },
      { name: 'due', type: 'unknown', required: false },
    ]);
    expect(model.records[0]?.fields.map((f) => f.type)).toEqual([
      'text',
      'text',
      'text',
      'date',
      'list',
      'object',
      'unknown',
    ]);
  });

  it('says the relationships in words', () => {
    expect(model.relationships).toEqual([
      {
        from: 'accounts',
        field: 'tagIds',
        to: 'tag',
        many: true,
        words:
          'Each row in accounts lists any number of tags (tagIds). The prototype has no sample tag rows.',
      },
      {
        from: 'accounts',
        field: 'homeTownId',
        to: 'homeTown',
        many: false,
        words:
          'Each row in accounts may belong to one home town (homeTownId). The prototype has no sample home town rows.',
      },
      {
        from: 'notes',
        field: 'accountId',
        to: 'accounts',
        many: false,
        words: 'Each row in notes belongs to one row in accounts (accountId).',
      },
    ]);
  });

  it('lists what changed against the approved model', () => {
    const approved = inferModel({
      'prototype/data/notes.ts': {
        notes: [{ id: 'n1', title: null, body: 'Rice' }],
        tips: [{ id: 't1' }],
      },
    });
    expect(modelChanges(approved, model)).toEqual([
      { change: 'added', record: 'accounts' },
      {
        change: 'changed',
        record: 'notes',
        field: 'title',
        from: 'unknown, optional',
        to: 'text, required',
      },
      { change: 'added', record: 'notes', field: 'createdAt' },
      { change: 'added', record: 'notes', field: 'accountId' },
      { change: 'added', record: 'notes', field: 'pinned' },
      { change: 'added', record: 'notes', field: 'due' },
      { change: 'removed', record: 'notes', field: 'body' },
      { change: 'removed', record: 'tips' },
    ]);
    expect(modelChanges(model, model)).toEqual([]);
  });
});

describe('readModel', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'ape-data-'));
    await mkdir(join(root, 'prototype', 'data'), { recursive: true });
    await writeFile(
      join(root, 'prototype', 'data', 'notes.ts'),
      `export const notes = ${JSON.stringify(notes)};\n`,
    );
    await writeFile(join(root, 'prototype', 'data', 'notes.test.ts'), 'throw new Error("no");\n');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads the sample data files, tests left out', async () => {
    const model = await readModel(root);
    expect(model.records.map((r) => r.name)).toEqual(['notes']);
  });
});
