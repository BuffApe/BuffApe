import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type Approval,
  ApprovalRefused,
  checkApproval,
  deployKey,
} from './commands/server/approval.ts';
import { deployLocal } from './commands/server/deploy-local.ts';
import {
  deployScript,
  parseState,
  SCRIPT_EXIT,
  stateScript,
} from './commands/server/deploy-script.ts';
import { SCRIPT_COMMAND } from './commands/server/script.ts';
import { StepFailed } from './commands/server/ssh.ts';
import { PACKAGES_LABEL, type PackageReader } from './commands/server/system-packages.ts';

/** A made-up signing key, and its public half as the server's settings hold it. */
function keys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const x = publicKey.export({ format: 'jwk' }).x as string;
  return { privateKey, publicKey: Buffer.from(x, 'base64url').toString('base64') };
}
const signer = keys();
const IMAGE = `sha256:${'d'.repeat(64)}`;
const NOW = new Date('2026-10-18T12:00:00Z');
const approved: Approval = {
  product: 'shop',
  image: IMAGE,
  commit: 'abcdef1234567',
  expires: '2026-10-18T13:00:00Z',
};
/** An approval file: the approval as a string, and the signature of exactly that string. */
const file = (approval: object = approved, key = signer.privateKey) => {
  const text = JSON.stringify(approval);
  return JSON.stringify({
    approval: text,
    signature: sign(null, Buffer.from(text), key).toString('base64'),
  });
};

describe('a deploy approval', () => {
  it('is taken when the server’s key verifies it and it has not expired', () => {
    expect(checkApproval(file(), signer.publicKey, NOW)).toEqual(approved);
  });

  it('is refused unsigned, signed by another key, changed, expired or malformed, never naming a secret', () => {
    const refused = (text: string, key = signer.publicKey) => {
      try {
        checkApproval(text, key, NOW);
      } catch (error) {
        expect(error).toBeInstanceOf(ApprovalRefused);
        return (error as Error).message;
      }
      throw new Error('it was taken');
    };
    expect(refused(file(approved, keys().privateKey))).toMatch(
      /not signed by the key this server trusts/,
    );
    const signed = JSON.parse(file());
    const changed = { ...signed, approval: signed.approval.replace('shop', 'shoq') };
    expect(refused(JSON.stringify(changed))).toMatch(/not signed by the key/);
    expect(refused(JSON.stringify({ approval: signed.approval, signature: '' }))).toMatch(
      /not signed/,
    );
    expect(refused(file({ ...approved, expires: '2026-10-18T11:59:59Z' }))).toMatch(/expired at/);
    expect(refused(file({ ...approved, image: 'shop:latest' }))).toMatch(/no image ID/);
    expect(refused(file({ ...approved, product: '../etc' }))).toMatch(/names no product/);
    expect(refused(file({ ...approved, commit: 'main' }))).toMatch(/names no commit/);
    expect(refused(file({ ...approved, expires: 'soon' }))).toMatch(/no expiry/);
    expect(refused('not json')).toMatch(/not an approval/);
    expect(refused(JSON.stringify({ approval: approved, signature: 'x' }))).toMatch(
      /not an approval/,
    );
    expect(refused(file(), '')).toMatch(/has no APE_DEPLOY_PUBLIC_KEY/);
    expect(refused(file(), 'c2hvcnQ=')).toMatch(/not an Ed25519 public key/);
  });

  it('checks the key setup is given', () => {
    expect(deployKey(signer.publicKey).asymmetricKeyType).toBe('ed25519');
    expect(() => deployKey('c2hvcnQ=')).toThrow(/32 bytes, base64/);
  });
});

describe('ape deploy --local', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-approval-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const answer = (key = signer.publicKey) =>
    `api=https://192.0.2.10\narch=amd64\ninternal=yes\nrunning=old\ndeploy_key=${key}\n`;

  /** A local deploy with the machine's shell stubbed: what it read and ran. */
  async function local(
    text: string | null,
    opts: {
      key?: string;
      fails?: number;
      output?: string;
      readPackages?: PackageReader;
      acceptNewerContent?: boolean;
    } = {},
  ) {
    const path = join(dir, `approval-${Math.random()}.json`);
    if (text !== null) writeFileSync(path, text);
    const read: string[] = [];
    const ran: string[] = [];
    const result = await deployLocal(
      'shop:built-here',
      { approval: path, json: true, acceptNewerContent: opts.acceptNewerContent },
      {
        now: () => NOW,
        log: () => {},
        readPackages: opts.readPackages ?? (() => ''),
        read: async (command, input) => {
          read.push(input);
          expect(command).toBe(SCRIPT_COMMAND);
          return answer(opts.key);
        },
        run: async (_command, input) => {
          ran.push(String(input));
          if (opts.fails) throw new StepFailed('this machine', opts.fails);
          return opts.output ?? '';
        },
      },
    );
    return { result, read, ran };
  }

  it("passes the owner's --accept-newer-content to the check here too", async () => {
    const { ran } = await local(file(), { acceptNewerContent: true });
    expect(ran[0]).toContain('ape publish check --accept-newer-content </dev/null');
  });

  it('runs the same steps as ape deploy here, with the approved image only', async () => {
    const { result, read, ran } = await local(file());
    expect(read).toEqual([stateScript('shop')]);
    const state = parseState(answer(), 'this machine', 'shop');
    expect(ran).toEqual([deployScript('shop', state, { ref: 'shop:built-here', approved: IMAGE })]);
    expect(result).toMatchObject({
      ok: true,
      result: 'deployed',
      product: 'shop',
      commit: 'abcdef1234567',
      image: IMAGE,
      error: null,
    });
  });

  it("records the approved image's system packages by its ID after the deploy, or null", async () => {
    const asked: string[][] = [];
    const readPackages = (args: string[]) => {
      asked.push(args);
      return args[0] === 'image' ? 'openssh-client\n' : 'openssh-client\t1:9.2p1-2+deb12u3\n';
    };
    const { result } = await local(file(), { readPackages });
    expect(result.systemPackages).toEqual({ 'openssh-client': '1:9.2p1-2+deb12u3' });
    expect(asked[0]).toEqual([
      'image',
      'inspect',
      '--format',
      `{{index .Config.Labels "${PACKAGES_LABEL}"}}`,
      IMAGE,
    ]);
    expect(asked[1]).toContain('--pull=never');
    expect(asked[1]).toContain(IMAGE);
    // A refused or failed deploy reads nothing and records none: the ID check runs first.
    for (const fails of [SCRIPT_EXIT.notApproved, SCRIPT_EXIT.rolledBack]) {
      asked.length = 0;
      const ended = await local(file(), { readPackages, fails });
      expect(ended.result.systemPackages).toBeNull();
      expect(asked).toEqual([]);
    }
    expect((await local(file())).result.systemPackages).toEqual({});
    const down = await local(file(), {
      readPackages: () => {
        throw new Error('Cannot connect to the Docker daemon');
      },
    });
    expect(down.result).toMatchObject({ result: 'deployed', systemPackages: null });
  });

  it('includes orphan warnings in local deploy results too', async () => {
    const warnings = [{ extension: 'alpha', count: 3 }];
    const { result } = await local(file(), { output: JSON.stringify({ intakeOrphans: warnings }) });
    expect(result).toMatchObject({ ok: true, result: 'deployed', warnings });
  });

  it('keeps an unchecked local result distinct from a confirmed empty check', async () => {
    for (const output of ['', '{"intakeOrphans":null}', '{"intakeOrphans":[]}']) {
      const { result } = await local(file(), { output });
      const warnings = output === '{"intakeOrphans":[]}' ? [] : [{ kind: 'intake-unchecked' }];
      expect(result).toMatchObject({ ok: true, result: 'deployed', warnings });
    }
  });

  it('refuses before any step runs: unsigned, another key, expired, no file', async () => {
    for (const [text, key] of [
      [file(approved, keys().privateKey), undefined],
      [file({ ...approved, expires: '2026-10-01T00:00:00Z' }), undefined],
      [file(), keys().publicKey],
      [null, undefined],
    ] as const) {
      const { result, ran } = await local(text, key ? { key } : {});
      expect(ran).toEqual([]);
      expect(result).toMatchObject({ ok: false, result: 'refused' });
    }
  });

  it('answers a rollback, and an image other than the approved one, as the script says', async () => {
    expect((await local(file(), { fails: SCRIPT_EXIT.rolledBack })).result.result).toBe(
      'rolled_back',
    );
    expect((await local(file(), { fails: SCRIPT_EXIT.notApproved })).result).toMatchObject({
      result: 'refused',
      error: 'The image is not the one the approval names: nothing was changed.',
    });
    const odd = await deployLocal('-x', { approval: 'none' });
    expect(odd).toMatchObject({ result: 'failed', error: '-x is not an image.' });
  });
});
