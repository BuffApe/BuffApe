import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineScenes } from '@buffcore/config';
import { themes } from '@buffcore/tokens';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as reports from './commands/prototype/report.ts';
import { snapshot } from './commands/prototype/snapshot-command.ts';
import * as redaction from './commands/ui/snapshot-redaction.ts';
import * as project from './project.ts';
import { browserFixture, chromiumInstalled } from './test/prototype-browser.ts';

describe.skipIf(!chromiumInstalled)('font hints through the snapshot command', () => {
  const site = browserFixture();
  afterEach(() => {
    process.exitCode = 0;
  });

  it.each([false, true])(
    'keeps an advisory report passing (JSON: %s)',
    async (json) => {
      const run = await site.run(json ? 'json' : 'terminal');
      const theme = {
        ...themes.neutral,
        font: { ...themes.neutral.font, body: ['Inter', 'sans-serif'] as const },
      };
      const scenes = defineScenes({
        theme,
        scenes: [
          {
            key: 'fonts',
            title: 'Fonts',
            surface: 'app',
            view: 'V',
            props: { text: 'Overview Recent activity Another row Code sample' },
          },
        ],
      });
      await mkdir(join(run.out, 'prototype'));
      await writeFile(
        join(run.out, 'prototype/scenes.ts'),
        `export default ${JSON.stringify(scenes)}`,
      );
      vi.stubEnv('LC_ALL', 'en');
      vi.spyOn(project, 'findRoot').mockReturnValue(run.out);
      vi.spyOn(project, 'loadEnv').mockReturnValue({
        APE_ENV: 'development',
        APE_APP_URL: site.url,
        APE_ADMIN_URL: site.url,
      } as ReturnType<typeof project.loadEnv>);
      vi.spyOn(project, 'loadProduct').mockResolvedValue({
        name: 'fixture',
        buffcore: '0.0.0',
        platforms: ['web'],
        locales: ['en'],
        features: [],
      });
      vi.spyOn(reports, 'shortCommit').mockReturnValue('abc1234');
      vi.spyOn(reports, 'unsavedWork').mockReturnValue(false);
      vi.spyOn(redaction, 'configuredSnapshotRedact').mockReturnValue((text) => text);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      await snapshot({ json });
      const output = json ? JSON.parse(String(stdout.mock.lastCall?.[0])) : log.mock.calls.flat();
      stdout.mockRestore();
      expect(process.exitCode, JSON.stringify(output)).toBe(0);
      const report = reports.newestReport(run.out);
      await expect(report).resolves.toMatchObject({ problems: [], hints: expect.any(Array) });
      const stored = JSON.parse(
        await readFile(join(run.out, 'prototype/snapshots/abc1234/report.json'), 'utf8'),
      );
      expect(stored.hints).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            scene: 'fonts',
            detail: expect.stringMatching(
              /^Hint to review: scene "fonts" renders "Overview" in "[^"]+" instead of "Inter"\.$/,
            ),
          }),
        ]),
      );
      if (json) expect(output).toMatchObject({ ok: true, problems: [] });
      else {
        expect(output).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/^Every check passed\./),
            expect.stringMatching(/^Hint to review: scene "fonts"/),
          ]),
        );
      }
    },
    60_000,
  );
});
