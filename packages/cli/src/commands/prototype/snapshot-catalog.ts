import { transform } from 'esbuild';
import { inProse, tokenize } from './milestone-tokens.ts';

/**
 * The route's scene data comes from the normalized scene already in the fingerprint. Keep
 * evaluation of the catalog and its imports, including CSS and any top-level side effects.
 */
export async function catalogForWalk(bytes: Buffer): Promise<string | undefined> {
  const { code } = await transform(bytes.toString('utf8'), { loader: 'ts' });
  const tokens = tokenize(code, false);
  if (!tokens) return;
  const prefix = 'export default ';
  const defaults = [...tokens.code.matchAll(/^export default /gm)].filter(
    (match) => !inProse(tokens.prose, match.index),
  );
  const [declaration] = defaults;
  if (!declaration || defaults.length !== 1) return;
  const body = code.slice(declaration.index + prefix.length);
  // defineScenes only validates and normalizes its argument. Still evaluate the argument itself.
  const imported = /^import \{ defineScenes \} from "@buffcore\/config";$/m;
  const definition = imported.exec(tokens.code);
  const trusted = definition && !inProse(tokens.prose, definition.index);
  const value =
    trusted && body.startsWith('defineScenes(') ? body.slice('defineScenes'.length) : body;
  return `${code.slice(0, declaration.index)}const __snapshotCatalogValue = ${value}`;
}
