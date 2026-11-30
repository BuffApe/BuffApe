import type { ReviewProof } from '../prototype/review-snapshot.ts';
import { recordVersion, VersionRefusal } from '../prototype/versions.ts';
import { commandT, resultOf } from './commands.ts';
import { HostSaveRefusal, publishSave } from './host-save.ts';
import { prototypeSource, verifyRecordProof } from './prototype-review.ts';
import type { UiRequest } from './routes.ts';
import type { Runner } from './runner.ts';

/** Hosted Record stays in this process so the authority sees bytes before they become visible. */
export async function hostRecord(
  runner: Runner,
  id: string,
  proof: ReviewProof,
  request: UiRequest,
) {
  if (runner.all()[id]?.state === 'running')
    return { status: 409, body: { error: commandT('ui.run.running', { id }) } };
  runner.record(id, { state: 'running' });
  try {
    const root = proof.checkout;
    const check = () => verifyRecordProof(prototypeSource(root, proof.change), proof);
    check();
    const record = await recordVersion(
      root,
      proof.change,
      commandT('ui.prototype.reason'),
      new Date(),
      false,
    );
    await publishSave(
      root,
      'prototype-version',
      `prototype/versions/${proof.change}.json`,
      `${JSON.stringify(record, null, 2)}\n`,
      request,
      check,
    );
    runner.record(id, resultOf(id, 0, JSON.stringify(record)));
    return { status: 202, body: { ok: true } };
  } catch (error) {
    const detail = error instanceof VersionRefusal ? error.message : commandT('ui.snapshot.proof');
    runner.record(id, { state: 'failed', output: detail });
    return {
      status: 409,
      body: error instanceof HostSaveRefusal ? error.result() : { error: detail },
    };
  }
}
