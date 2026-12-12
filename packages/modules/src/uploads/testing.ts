import { defineProduct, type ProductConfig } from '@buffcore/config';
import { DEVICE_HEADER, PROFILE_HEADER } from '@buffcore/contracts/devices';
import { runSeeds, uuidv7 } from '@buffcore/db';
import type { Actor, Ctx, ModuleManifest } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { createStorage, ensureBucket } from '@buffcore/storage';
import { z } from 'zod';
import type { ConsentConfig } from '../consent/config.ts';
import { Device } from '../devices/entities.ts';
import { hashSecret } from '../devices/grants.ts';
import { closeAuth } from '../identity/auth.ts';
import { Account } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { Profile } from '../profiles/entities.ts';
import { PROFILES } from '../profiles/seeds.ts';
import type { UploadFile, UploadRef, UploadsConfig } from './config.ts';
import { uploadKeys } from './files.ts';

/**
 * Test helpers for uploads: a product with profiles, devices and uploads on, made-up people (the
 * identity and profiles seeds, and another account with one profile), a device in profile mode
 * with a real grant, actors from a header, and a processor that remembers what it was given.
 */

export const ACCOUNT = MINIMAL.account.id;
export const { first, second } = PROFILES;
export const OTHER = {
  account: '01928c6e-0000-7000-8000-0000000000c1',
  member: '01928c6e-0000-7000-8000-0000000000c2',
  profile: '01928c6e-0000-7000-8000-0000000000c3',
};

/** What the processor was given, in order; `fail` makes it throw, `answer` replaces its file. */
export const processed: { file: UploadFile; upload: UploadRef; actor: Actor | null }[] = [];
export const processor = {
  fail: false,
  answer: null as UploadFile | null,
  /** Runs inside the processor, before it answers (e.g. to delete the upload meanwhile). */
  during: null as ((ctx: Ctx, upload: UploadRef) => Promise<void>) | null,
};

async function redact(file: UploadFile, ctx: Ctx, upload: UploadRef): Promise<UploadFile> {
  processed.push({ file, upload, actor: ctx.actor });
  await processor.during?.(ctx, upload);
  if (processor.fail) throw new Error('The made-up processor refused the file');
  if (processor.answer) return processor.answer;
  const text = `redacted:${new TextDecoder().decode(file.bytes)}`;
  return { bytes: new TextEncoder().encode(text), type: 'image/png' };
}

/**
 * A photo kind with a cap of about 1 KB kept for 7 days, a scan kind kept for 3, a kind kept
 * until it is deleted, and one the product owns, uploaded by writers.
 */
export const uploads: UploadsConfig = {
  kinds: {
    photo: { types: ['image/png', 'image/jpeg'], maxMb: 0.001, keepDays: 7, process: redact },
    scan: { types: ['application/pdf'], maxMb: 1, keepDays: 3, process: redact },
    kept: { types: ['image/png'], maxMb: 1, keepDays: null, process: redact },
    shared: {
      types: ['image/png'],
      maxMb: 1,
      keepDays: null,
      owner: 'product',
      roles: ['writer'],
      process: redact,
    },
  },
};

export const mia = actAs({ kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] });
export const otherMember = actAs({ kind: 'member', id: OTHER.member, accountIds: [OTHER.account] });
export const owner = actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] });
/** The Owner as a member of the seeded account too (an operator can be both). */
export const ownerInFamily = actAs({
  kind: 'operator',
  id: MINIMAL.owner.id,
  roles: ['owner'],
  accountIds: [ACCOUNT],
});

/** The seeded account's tablet, which may act as both its profiles. */
export const TABLET_SECRET = 'made-up-tablet-secret-0123456789';
/** A device's headers: its grant, and the profile it acts as if one is picked. */
export const tablet = (profileId?: string) => ({
  [DEVICE_HEADER]: TABLET_SECRET,
  ...(profileId ? { [PROFILE_HEADER]: profileId } : {}),
});

export interface UploadsTest {
  t: TestApp;
  /** Upload a file as these headers, remembering its ID so `close` removes its files. */
  upload(
    kind: string,
    body: string | Buffer,
    headers: Record<string, string>,
    query?: string,
  ): Promise<Awaited<ReturnType<TestApp['server']['inject']>>>;
  close(): Promise<void>;
}

/** A required consent about a profile, given with BuffCore's test method. */
const consent: ConsentConfig = {
  kinds: {
    parental: {
      label: 'Parental',
      about: 'profile',
      required: true,
      text: 'parental',
      methods: ['test'],
    },
  },
  methods: {},
};

/**
 * A whole app with profiles, devices and uploads on (and consent, when asked), seeded, with the
 * bucket ready.
 */
export async function uploadsApp(
  options: {
    consent?: boolean;
    extensions?: ProductConfig['extensions'];
    modules?: readonly ModuleManifest[];
  } = {},
): Promise<UploadsTest> {
  const product = defineProduct({
    name: 'test',
    buffcore: '0.5.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: [
      'profiles',
      'devices',
      'uploads',
      ...(options.consent ? (['consent'] as const) : []),
    ],
    ...(options.extensions ? { extensions: options.extensions } : {}),
  });
  const profiles = { displayPrefix: 'T', settings: z.object({}) };
  const devices = {
    pairing: { digits: 6, minutes: 10 },
    gate: { digits: 4, tries: 3, waitSeconds: 30 },
  };
  const t = await createTestApp({
    modules: [
      ...buffcoreModules(product, { profiles, devices, uploads, consent }),
      ...(options.modules ?? []),
    ],
    product,
  });
  await ensureBucket(t.app.env);
  await seed(t);
  const ids = new Set<string>();
  return {
    t,
    async upload(kind, body, headers, query = '') {
      const res = await t.server.inject({
        method: 'POST',
        url: `/v1/uploads/${kind}${query}`,
        headers,
        payload: body,
      });
      if (res.statusCode === 200) ids.add(res.json().id);
      return res;
    },
    async close() {
      const storage = createStorage(t.app.env);
      for (const id of ids) for (const key of uploadKeys(id)) await storage.remove(key);
      await closeAuth(t.app);
      await t.close();
    },
  };
}

async function seed(t: TestApp): Promise<void> {
  const em = t.app.orm.em.fork();
  await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
  em.create(Account, { id: OTHER.account, displayId: 'T-OTHER1', kind: 'default' });
  em.create(Profile, {
    id: OTHER.profile,
    displayId: 'T-OTHER2',
    accountId: OTHER.account,
    displayName: 'Kai Other',
    locale: 'es',
    settings: {},
  });
  em.create(Device, {
    id: uuidv7(),
    accountId: ACCOUNT,
    name: 'Kitchen tablet',
    profileIds: [first.id, second.id],
    secretHash: hashSecret(TABLET_SECRET),
    createdBy: MINIMAL.member.id,
  });
  await em.flush();
}
