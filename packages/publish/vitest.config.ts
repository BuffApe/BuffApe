import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

const floors = coverage({ lines: 99, branches: 97, functions: 99, statements: 99 });

export default defineConfig({
  test: {
    maxWorkers,
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit. The console's
    // wiring (the screens reading routes, the Tiptap editor's React parts, the files' I/O) is
    // checked in a browser, on the playground; every view and all the logic beside it are tested
    // here.
    coverage: {
      ...floors,
      exclude: [
        ...(floors.exclude ?? []),
        'src/admin/**/*Screen.tsx',
        'src/admin/editor/{BodyEditor,FormBlockView}.tsx',
        'src/admin/editor/setup.ts',
        'src/admin/media/{files.ts,MediaThumb.tsx}',
        'src/admin/index.ts',
      ],
    },
  },
});
