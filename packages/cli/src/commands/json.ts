// `--json`: a command's result as one JSON object on stdout, with exit codes a program can rely on
// (AI_NATIVE.md). BuffApe's runner reads them instead of parsing words that change.

/** A command's result: `ok` when it did what was asked and every check passed. */
export interface JsonResult {
  ok: boolean;
}

/**
 * Run `work` and print its result as JSON on stdout. Exit 0 when it is `ok`, 1 when it ran and a
 * check failed, 2 with `{ "ok": false, "error" }` when it couldn't run. While `work` runs, what
 * it logs goes to stderr, so stdout holds only the JSON.
 */
export async function printJson(work: () => Promise<JsonResult>): Promise<void> {
  const log = console.log;
  console.log = console.error;
  let result: JsonResult & { error?: string };
  try {
    result = await work();
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    process.exitCode = 2;
  } finally {
    console.log = log;
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
