// The mark in the studio's top bar ships with the CLI (assets/brand) and is served to the studio's
// page from one fixed path, the way its fonts are (fonts.ts). The page asks for it with no referrer,
// so the request never carries the page's address, which can still hold the one-time token.
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import { workbenchApi } from '@buffcore/contracts/workbench';
import { runningCli } from '../../bundled.ts';

/** Answers the mark's path and returns true; any other path is left alone. */
export async function studioMark(
  path: string,
  res: ServerResponse,
  cli = runningCli(),
): Promise<boolean> {
  if (path !== workbenchApi.mark) return false;
  const body = await readFile(join(cli, 'assets', 'brand', 'ape-mark.png'));
  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': String(body.length),
    'cache-control': 'public, max-age=86400',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
  return true;
}
