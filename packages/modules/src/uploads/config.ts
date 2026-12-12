import { isUploadKind } from '@buffcore/config';
import type { Ctx } from '@buffcore/server';
import { featureConfig } from '../shared/feature-config.ts';

/** A file as uploads hands it to a processor, and as the processor answers it. */
export interface UploadFile {
  bytes: Uint8Array;
  /** Its media type, e.g. `image/jpeg`. */
  type: string;
}

/** Which upload a processor is working on, e.g. to keep what it found about it. */
export interface UploadRef {
  id: string;
  kind: string;
  /** Null for a kind the product owns. */
  accountId: string | null;
  profileId: string | null;
}

/**
 * The product's processing, run once on the worker as the person who uploaded (e.g. redact an
 * image); the original goes after. It answers the file to keep. A throw fails the upload.
 */
export type UploadProcessor = (
  file: UploadFile,
  ctx: Ctx,
  upload: UploadRef,
) => Promise<UploadFile>;

/** A kind of upload: the types it takes, its size cap, how long the processed file stays. */
export interface UploadKind {
  /** Media types it takes, e.g. `['image/jpeg', 'image/png']`. */
  types: readonly string[];
  /** The size cap, in megabytes (1,048,576 bytes each). */
  maxMb: number;
  /**
   * Days after the upload when it is deleted, processed file and all; `null` keeps it until it is
   * deleted (`deleteUpload`, or with its account or profile).
   */
  keepDays: number | null;
  /**
   * Who its files belong to: an account (the default), uploaded by its members and devices, or
   * the product, uploaded by operators with one of `roles` (and Owner) and belonging to no
   * account, so no account's deletion takes them.
   */
  owner?: 'account' | 'product';
  /** For a kind the product owns: the operator roles that may upload and read it, besides Owner. */
  roles?: readonly string[];
  process: UploadProcessor;
}

/** What a product sets about uploads: `buffcoreModules(product, { uploads })`. */
export interface UploadsConfig {
  kinds: Readonly<Record<string, UploadKind>>;
}

/** The cap Fastify and server-side callers use, in whole bytes. */
export const fileLimit = (kind: UploadKind) => Math.floor(kind.maxMb * 1_048_576);

/** The allowed media type, lowercased and without parameters. */
export function acceptedType(kind: UploadKind, type: string | undefined): string | undefined {
  const normalized = type?.split(';')[0]?.trim().toLowerCase();
  if (normalized && kind.types.includes(normalized)) return normalized;
}

/** A media type as `content-type` names it, without parameters. */
const MEDIA_TYPE = /^[a-z0-9][a-z0-9.+_-]*\/[a-z0-9][a-z0-9.+_-]*$/;

/** What is wrong with a kind, or null when it can work. */
function kindProblem(key: string, kind: UploadKind): string | null {
  if (!isUploadKind(key)) return 'its key must be lowercase letters, digits, "_" or "-"';
  if (kind.types.length === 0 || kind.types.some((type) => !MEDIA_TYPE.test(type))) {
    return 'its types must be lowercase media types like "image/jpeg"';
  }
  if (!(kind.maxMb > 0)) return 'its maxMb must be more than 0';
  if (kind.keepDays !== null && !(kind.keepDays > 0))
    return 'its keepDays must be more than 0, or null to keep files until deleted';
  if (kind.owner !== undefined && kind.owner !== 'account' && kind.owner !== 'product')
    return 'its owner must be "account" or "product"';
  if (kind.roles !== undefined && kind.owner !== 'product')
    return 'only a kind the product owns takes roles';
  if (typeof kind.process !== 'function') return 'it needs a process function';
  return null;
}

/** Refuse a configuration that can't work, when the module is made. */
export function checkUploadsConfig({ kinds }: UploadsConfig): void {
  for (const [key, kind] of Object.entries(kinds)) {
    const problem = kindProblem(key, kind);
    if (problem) throw new Error(`Upload kind "${key}": ${problem}`);
  }
}

const config = featureConfig<UploadsConfig>('uploads');
export const setUploadsConfig = config.set;
/** The product's uploads configuration; throws when the `uploads` feature is off. */
export const uploadsConfig = config.get;
