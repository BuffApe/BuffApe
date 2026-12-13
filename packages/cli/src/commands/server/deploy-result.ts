// How `ape deploy` ends, for a person and for a tool (`--json`, docs/AI_NATIVE.md): one result
// with the same keys every time, and an exit code a runner can act on.
import { track } from '../../usage.ts';
import { ApprovalRefused } from './approval.ts';
import { SCRIPT_EXIT } from './deploy-script.ts';
import type { DeployWarning } from './deploy-warnings.ts';
import { StepFailed } from './ssh.ts';

/** A deploy refused before any step, nothing changed: the server's stack differs from the product's. */
export class DeployRefused extends Error {
  override name = 'DeployRefused';
}

/** How a deploy ended. */
export type DeployOutcome = 'deployed' | 'unchanged' | 'rolled_back' | 'refused' | 'failed';

/**
 * The exit code for each, as every `--json` command's (AI_NATIVE.md): 0 when the new image (or
 * the same one) runs healthy; 1 when it ran and failed (the new image failed its health check,
 * whether or not the previous one answers again: `result` says which); 2 when it was refused
 * before any change (an approval, another deploy running, a server whose stack needs setup again,
 * a migration that takes away what the running release reads).
 */
export const DEPLOY_EXIT: Record<DeployOutcome, number> = {
  deployed: 0,
  unchanged: 0,
  failed: 1,
  rolled_back: 1,
  refused: 2,
};

/** `ape deploy --json`'s line. */
export interface DeployResult {
  ok: boolean;
  result: DeployOutcome;
  product: string;
  /** The commit: the checkout's, or the one the approval names (`--local`). */
  commit: string | null;
  /** The image's ID (`sha256:…`): the one built, or the one approved; null when none was. */
  image: string | null;
  /**
   * The system packages' installed versions in the image deployed (`server.systemPackages`), by
   * name: `{}` for none. `--local` reads them from the approved image (its label names the list);
   * `unchanged` from the image this computer built last time, when still here. Null when they
   * couldn't be read, or nothing was built (refused).
   */
  systemPackages: Record<string, string> | null;
  /** What went wrong, in a sentence; null when it worked. */
  error: string | null;
  /** Unrevoked key counts (expired too), or an explicit unchecked warning; no credentials. */
  warnings: DeployWarning[];
  ms: number;
}

/** A result filled in as a deploy goes; `end` says how it ended and how long it took. */
export function tracking() {
  const started = Date.now();
  const result: DeployResult = {
    ok: false,
    result: 'failed',
    product: '',
    commit: null,
    image: null,
    systemPackages: null,
    error: null,
    warnings: [{ kind: 'intake-unchecked' }],
    ms: 0,
  };
  const end = (how: { result: DeployOutcome; error?: string }): DeployResult => {
    Object.assign(result, how, { ms: Date.now() - started });
    result.ok = DEPLOY_EXIT[result.result] === 0;
    track('deploy_finished', { ok: result.ok, first: seen.first });
    return result;
  };
  /** `first`: the destination ran no image of this product before. */
  const seen = { first: false };
  return { result, end, seen };
}

/** What a failure means: a refusal, a rollback, or a failure. */
export function outcomeOf(error: unknown): { result: DeployOutcome; error: string } {
  if (error instanceof ApprovalRefused || error instanceof DeployRefused) {
    return { result: 'refused', error: error.message };
  }
  if (error instanceof StepFailed) {
    switch (error.code) {
      case SCRIPT_EXIT.rolledBack:
        return {
          result: 'rolled_back',
          error:
            'The new release failed its health check or a process kept restarting: the previous image runs again, healthy.',
        };
      case SCRIPT_EXIT.rollbackFailed:
        return {
          result: 'failed',
          error:
            'The new release failed its health check or a process kept restarting, and the previous image does not run healthy either: look at the server now.',
        };
      case SCRIPT_EXIT.firstFailed:
        return {
          result: 'failed',
          error:
            'The first release failed its health check or a process kept restarting, with no previous image to go back to: it was stopped and removed, so nothing of the product runs now, and the next deploy is a first deploy again. Its logs are kept on the server (the output above says where).',
        };
      case SCRIPT_EXIT.busy:
        return {
          result: 'refused',
          error: 'Another deploy of this product is running: nothing was changed.',
        };
      case SCRIPT_EXIT.notApproved:
        return {
          result: 'refused',
          error: 'The image is not the one the approval names: nothing was changed.',
        };
      case SCRIPT_EXIT.devTooling:
        return {
          result: 'refused',
          error:
            'The image holds a coding agent or development tooling (the output above names it): nothing was changed.',
        };
      case SCRIPT_EXIT.blocksRefused:
        return {
          result: 'refused',
          error:
            'A published or draft record would break with the new release (the output above names it): nothing was restarted, and the release that runs keeps serving. Records saved by a newer release can be accepted to go back anyway: deploy with --accept-newer-content.',
        };
      case SCRIPT_EXIT.unsafeMigration:
        return {
          result: 'refused',
          error:
            'A migration takes away what the running release reads (the output above names it): nothing was migrated or restarted.',
        };
    }
  }
  return { result: 'failed', error: error instanceof Error ? error.message : String(error) };
}

/** Say how it ended: the JSON line, or the failure for a person; the exit code either way. */
export function report(result: DeployResult, json: boolean): void {
  process.exitCode = DEPLOY_EXIT[result.result];
  if (json) console.log(JSON.stringify(result));
  else if (result.error) console.error(result.error);
}
