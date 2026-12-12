// `ape deploy --local <image> --approval <file>`: the same steps as `ape deploy`, run on the
// server itself by its own agent, so nobody opens SSH into it. The image is already on the
// machine; the approval says a person approved exactly that image (`approval.ts`), and anything
// unsigned, expired or for another image is refused before any step runs. It runs as root (sudo),
// with Node and @buffcore/cli on the machine.
import { readFileSync } from 'node:fs';
import { printIntakeWarnings } from '../intake-text.ts';
import { ApprovalRefused, checkApproval, readApproval } from './approval.ts';
import { type DeployResult, outcomeOf, tracking } from './deploy-result.ts';
import { deployScript, parseState, stateScript } from './deploy-script.ts';
import { intakeWarnings } from './deploy-warnings.ts';
import { SCRIPT_COMMAND } from './script.ts';
import { here, type RemoteRead, type RemoteRun } from './ssh.ts';
import { imagePackages, type PackageReader } from './system-packages.ts';

export interface LocalDeployOptions {
  /** The approval file. */
  approval: string;
  json?: boolean;
  /** As `ape deploy --accept-newer-content`: accept records a newer release saved. */
  acceptNewerContent?: boolean;
}

export interface LocalDeployDeps {
  run?: RemoteRun;
  read?: RemoteRead;
  now?: () => Date;
  log?: (line: string) => void;
  /** Reads the image's system packages (`system-packages.ts`); this machine's Docker when unset. */
  readPackages?: PackageReader;
}

/** `ape deploy --local`. Answers how it ended, as `ape deploy` does. */
export async function deployLocal(
  image: string,
  options: LocalDeployOptions,
  deps: LocalDeployDeps = {},
): Promise<DeployResult> {
  const machine = here(options.json ? 'stderr' : 'show');
  const { run = machine.run, read = machine.read, now = () => new Date() } = deps;
  const log = deps.log ?? (options.json ? console.error : console.log);
  const { result, end } = tracking();
  try {
    if (!image || image.startsWith('-')) throw new Error(`${image} is not an image.`);
    let text = '';
    try {
      text = readFileSync(options.approval, 'utf8');
    } catch {
      throw new ApprovalRefused(
        `The approval is refused: ${options.approval} cannot be read. Nothing was changed.`,
      );
    }
    // Which product's settings hold the key that checks it: the approval says, then is checked.
    const { product } = readApproval(text).approval;
    result.product = product;
    const state = parseState(
      await read(SCRIPT_COMMAND, stateScript(product)),
      'this machine',
      product,
    );
    const approval = checkApproval(text, state.deployKey ?? '', now());
    Object.assign(result, { commit: approval.commit, image: approval.image });
    log(
      `Deploying ${product} at ${approval.commit.slice(0, 12)} on this machine (${state.api}), as approved until ${approval.expires}.`,
    );
    result.warnings = intakeWarnings(
      await run(
        SCRIPT_COMMAND,
        deployScript(product, state, {
          ref: image,
          approved: approval.image,
          acceptNewerContent: Boolean(options.acceptNewerContent),
        }),
      ),
    );
    printIntakeWarnings(result.warnings, log);
    // What the approved image holds, read by its ID once the deploy proved that is what runs; a
    // failed read is said and leaves null, never a guess.
    try {
      result.systemPackages = await imagePackages(approval.image, deps.readPackages);
    } catch (error) {
      log(error instanceof Error ? error.message : String(error));
    }
    log(`Deployed: ${state.api} runs the approved image and answers healthy.`);
    return end({ result: 'deployed' });
  } catch (error) {
    return end(outcomeOf(error));
  }
}
