import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from 'node:crypto';

/**
 * A software authenticator for the passkey tests, never a browser's: it makes an ES256 key pair
 * for a relying party and answers the library's options as a browser's WebAuthn JSON does
 * (`PublicKeyCredential.toJSON()`), with "none" attestation.
 */

const b64url = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString('base64url');
const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();

/** The CBOR the authenticator writes: unsigned and negative integers, bytes, text and maps. */
type Cbor = number | Uint8Array | string | Map<number | string, Cbor>;

function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  return Buffer.from([(major << 5) | 25, length >> 8, length & 0xff]);
}

function cbor(value: Cbor): Buffer {
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const text = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, text.length), text]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value]);
  const parts = [...value].flatMap(([k, v]) => [cbor(k), cbor(v)]);
  return Buffer.concat([head(5, value.size), ...parts]);
}

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

export interface Authenticator {
  /** The credential's ID, as the library stores it (`credential_id`). */
  id: string;
  /** Its public key as the library stores it (`public_key`): the COSE key in base64. */
  publicKey: string;
  /** Answers `generate-register-options`: the body's `response` for `verify-registration`. */
  create(options: { challenge: string }): Record<string, unknown>;
  /** Answers `generate-authenticate-options`: the body's `response` for `verify-authentication`. */
  get(options: { challenge: string }): Record<string, unknown>;
}

/**
 * An authenticator for `rpId` at `origin`. `verified: false` skips the person's confirmation (no
 * PIN or fingerprint); `signWith` signs with another authenticator's key, as a forger would.
 */
export function softAuthenticator(
  rpId: string,
  origin: string,
  opts: { verified?: boolean; id?: string; signWith?: KeyObject } = {},
): Authenticator & { privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = cbor(
    new Map<number, Cbor>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x ?? '', 'base64url')],
      [-3, Buffer.from(jwk.y ?? '', 'base64url')],
    ]),
  );
  const rawId = opts.id ? Buffer.from(opts.id, 'base64url') : randomBytes(16);
  const id = b64url(rawId);
  const flags = UP | (opts.verified === false ? 0 : UV);
  let counter = 0;
  const authData = (extra: number, rest: Buffer[] = []) => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter);
    return Buffer.concat([sha256(rpId), Buffer.from([flags | extra]), count, ...rest]);
  };
  const clientData = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id,
    privateKey,
    publicKey: cose.toString('base64'),
    create({ challenge }) {
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(rawId.length);
      const data = authData(AT, [Buffer.alloc(16), idLength, rawId, cose]);
      const attestation = cbor(
        new Map<string, Cbor>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', data],
        ]),
      );
      return {
        id,
        rawId: id,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(clientData('webauthn.create', challenge)),
          attestationObject: b64url(attestation),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      };
    },
    get({ challenge }) {
      counter += 1;
      const data = authData(0);
      const client = clientData('webauthn.get', challenge);
      const signature = createSign('SHA256')
        .update(Buffer.concat([data, sha256(client)]))
        .sign(opts.signWith ?? privateKey);
      return {
        id,
        rawId: id,
        type: 'public-key',
        response: {
          clientDataJSON: b64url(client),
          authenticatorData: b64url(data),
          signature: b64url(signature),
        },
        clientExtensionResults: {},
      };
    },
  };
}
