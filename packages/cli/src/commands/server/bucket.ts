// The bucket a server's uploads and backups go to, which `ape server setup` needs: the person makes
// it, at another provider than the server's, so production's backups are off-site (BC-D15). Setup
// names what it needs and where to get one, and checks it answers before anything changes; nothing
// makes it, since a production bucket comes with the person's own account.
import { checkBucket, type StorageEnv, StorageError } from '@buffcore/storage';

/** The bucket's settings the settings file must name (`APE_S3_REGION` has a default). */
export const BUCKET = [
  'APE_S3_ENDPOINT',
  'APE_S3_BUCKET',
  'APE_S3_ACCESS_KEY',
  'APE_S3_SECRET_KEY',
];

/** What the bucket is and where to get one, for setup's messages. */
export const GET_A_BUCKET =
  "an S3-compatible bucket at another provider than the server's, so backups are off-site (Cloudflare R2, Backblaze B2, Amazon S3 or another), and a key that can read, write, list and delete in it: its address (APE_S3_ENDPOINT, https://…), its name (APE_S3_BUCKET), the key (APE_S3_ACCESS_KEY, APE_S3_SECRET_KEY) and, when the provider names one, its region (APE_S3_REGION). Make the bucket first: nothing makes it for you.";

/**
 * Whether the bucket answers to the file's key, as the API's `/health` asks it: a bucket that
 * answers no (missing, or the wrong name, key or region) is refused; one this computer can't reach
 * at all may still answer the server, so that is only said.
 */
export async function checkTheBucket(
  env: StorageEnv,
  path: string,
  log: (line: string) => void,
  check: (env: StorageEnv) => Promise<void> = checkBucket,
): Promise<void> {
  try {
    await check(env);
  } catch (error) {
    const where = `${env.APE_S3_BUCKET} at ${env.APE_S3_ENDPOINT}`;
    if (error instanceof StorageError)
      throw new Error(
        `The bucket ${where} refused ${path}'s key (${error.message}): make the bucket, or fix its name, key or region (${GET_A_BUCKET}). The API's /health asks the same, so a deploy fails until it answers. Nothing was changed.`,
      );
    log(
      `Warning: this computer can't reach the bucket ${where} (${error instanceof Error ? error.message : String(error)}). The server must, or the API's /health says storage is down.`,
    );
  }
}
