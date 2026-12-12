// The studio runs this file only in a fresh, short-lived child (`content-child-run.ts`): it opens
// the product, so its code (a block's newer version, its upgrades) is read from disk anew, does one
// job of the Content place, closes the app's database and Redis, and exits. `argv`: the product's
// folder, the module whose `openApp` opens it, the job (`read` or `draft`) and a draft's template.
// Its one answer, as JSON, goes to file descriptor 3.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { App, Ctx } from '@buffcore/server';

/** Publish's entry under `publish.studio` (`packages/publish/src/studio/index.ts`). */
interface ContentStudio {
  read(ctx: Ctx): Promise<unknown>;
  startDraft(ctx: Ctx, key: string): Promise<{ itemId: string; path: string }>;
}

const [root = '', opener = '', job = '', template = ''] = process.argv.slice(2);
const say = (answer: unknown) => writeSync(3, JSON.stringify(answer));
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

let app: App | undefined;
try {
  const { openApp } = (await import(pathToFileURL(opener).href)) as {
    openApp: (root: string) => Promise<App>;
  };
  app = await openApp(root);
} catch (error) {
  say({ ok: false, stage: 'open', message: reason(error) });
}
if (app) {
  try {
    const studio = app.composition.registries.get('publish.studio')?.get('publish') as
      | ContentStudio
      | undefined;
    const adminUrl = app.env.APE_ADMIN_URL;
    if (job === 'read')
      say({
        ok: true,
        installed: app.modules.map((m) => m.key),
        adminUrl,
        // The first read also makes the starter drafts (`starters.ts`).
        content: studio ? await studio.read(app.ctx()) : null,
      });
    else if (!studio) say({ ok: false, stage: 'none' });
    else say({ ok: true, ...(await studio.startDraft(app.ctx(), template)), adminUrl });
  } catch (error) {
    say({ ok: false, stage: 'job', message: reason(error) });
  } finally {
    await app.close().catch(() => {});
  }
}
process.exit(0);
