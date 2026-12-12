// The deploy's step over published content (`deploy-script.ts`): after the migrations, which only
// add, and before the switch, the new image checks every published and draft record against its
// blocks and fields (`ape publish check`). The check only reads, so a refusal leaves the database
// and the running release as they were: the image is put back and nothing restarts. Records are
// upgraded later, as the new release reads and saves them; a product without published content
// passes at once.
import { PUBLISH_REFUSED } from '../publish-check.ts';

/**
 * Check published content with the new image, before the switch: exit `refused` when a record
 * would break (the check names each), `failed` when the check couldn't run. Either way the image
 * is put back (`put_back`) and nothing is restarted. `acceptNewer` is the owner's
 * `--accept-newer-content`: records saved by a newer release are warnings, not refusals.
 */
export function blocksCheck(refused: number, failed: number, acceptNewer = false): string {
  const flag = acceptNewer ? ' --accept-newer-content' : '';
  return `echo "Checking every published and draft record against the new release's blocks..."
if blocks_output=$(docker compose run --rm -T ape publish check${flag} </dev/null 2>&1); then
  [ -z "$blocks_output" ] || printf '%s\\n' "$blocks_output"
else
  check=$?
  [ -z "$blocks_output" ] || printf '%s\\n' "$blocks_output" >&2
  put_back
  if [ "$check" = ${PUBLISH_REFUSED} ]; then
    echo "Nothing was restarted: the release that runs keeps serving, and no record was changed." >&2
    exit ${refused}
  fi
  echo "The new image's check of published content could not run (exit code $check): nothing was restarted." >&2
  exit ${failed}
fi
`;
}
