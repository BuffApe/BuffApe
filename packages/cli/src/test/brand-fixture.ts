import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Theme, themes } from '@buffcore/tokens';
import { designState } from '../commands/design/state.ts';

/** A real, importable product theme, without package links in the throwaway product. */
export function writeBrand(
  root: string,
  base: keyof typeof themes = 'neutral',
  theme: Theme = themes[base],
) {
  mkdirSync(join(root, 'design'), { recursive: true });
  writeFileSync(
    join(root, 'design/theme.ts'),
    `const themes = { ${base}: ${JSON.stringify(theme)} };\nexport const theme = themes.${base};\n`,
  );
  writeFileSync(join(root, 'design/DESIGN.md'), '# Product brand\nClear words for founders.\n');
}

/** The design hash a snapshot of a product with the default brand says: Record recomputes it. */
export const brandDesign = await (async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-brand-'));
  try {
    writeBrand(dir);
    return (await designState(dir))?.hash;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();
