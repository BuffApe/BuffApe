// A deploy approval, which `ape deploy --local` needs (ARCHITECTURE.md, environments and
// deployment): what a person approved, signed with an Ed25519 key whose public half is the
// server's APE_DEPLOY_PUBLIC_KEY. One small JSON file:
//
//   { "approval": "{\"product\":\"shop\",\"image\":\"sha256:…\",\"commit\":\"…\",\"expires\":\"2026-10-19T12:00:00Z\"}",
//     "signature": "<the Ed25519 signature of the approval string's UTF-8 bytes, base64>" }
//
// The approval is signed as the very string the file holds, so no canonical form is needed.
import { createPublicKey, type KeyObject, verify } from 'node:crypto';

/** What a person approved: this image's config digest, of this product and commit, until then. */
export interface Approval {
  product: string;
  image: string;
  commit: string;
  expires: string;
}

/** An approval that is refused: before any step runs, and nothing changes. */
export class ApprovalRefused extends Error {
  override name = 'ApprovalRefused';
}

/** The server's public key (`APE_DEPLOY_PUBLIC_KEY`): the raw 32-byte Ed25519 key, base64. */
export function deployKey(value: string): KeyObject {
  const raw = Buffer.from(value, 'base64');
  if (raw.length !== 32) {
    throw new Error(
      'APE_DEPLOY_PUBLIC_KEY must be an Ed25519 public key: its 32 bytes, base64-encoded.',
    );
  }
  return createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
    format: 'jwk',
  });
}

const refuse = (why: string): never => {
  throw new ApprovalRefused(`The approval is refused: ${why}. Nothing was changed.`);
};

/** The approval a file holds, as it says, before anything is checked but its shape. */
export function readApproval(text: string): {
  approval: Approval;
  signed: string;
  signature: string;
} {
  let file: { approval?: unknown; signature?: unknown };
  let approval: Partial<Approval>;
  try {
    file = JSON.parse(text);
    approval = JSON.parse(String(file.approval));
  } catch {
    return refuse('the file is not an approval (JSON with "approval" and "signature")');
  }
  if (typeof file.approval !== 'string' || typeof file.signature !== 'string')
    return refuse('the file is not an approval (JSON with "approval" and "signature")');
  const { product, image, commit, expires } = approval;
  if (typeof product !== 'string' || !/^[a-z][a-z0-9-]*$/.test(product))
    return refuse('it names no product');
  if (typeof image !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(image))
    return refuse('it names no image ID (sha256:…)');
  if (typeof commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(commit))
    return refuse('it names no commit');
  if (typeof expires !== 'string' || Number.isNaN(Date.parse(expires)))
    return refuse('it has no expiry');
  return {
    approval: { product, image, commit, expires },
    signed: file.approval,
    signature: file.signature,
  };
}

/**
 * Check an approval against the server's public key: signed by its private half, and not
 * expired. Its image is checked against the image itself on the server, before any step.
 */
export function checkApproval(text: string, publicKey: string, now = new Date()): Approval {
  const { approval, signed, signature } = readApproval(text);
  if (!publicKey) {
    refuse(
      `${approval.product}'s server has no APE_DEPLOY_PUBLIC_KEY: add it to the settings file and run ape server setup`,
    );
  }
  let key: KeyObject | undefined;
  try {
    key = deployKey(publicKey);
  } catch {
    refuse("the server's APE_DEPLOY_PUBLIC_KEY is not an Ed25519 public key");
  }
  const signedRight = verify(
    null,
    Buffer.from(signed, 'utf8'),
    key as KeyObject,
    Buffer.from(signature, 'base64'),
  );
  if (!signedRight) refuse('it is not signed by the key this server trusts');
  if (Date.parse(approval.expires) <= now.getTime()) refuse(`it expired at ${approval.expires}`);
  return approval;
}
