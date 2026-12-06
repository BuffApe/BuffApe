import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type ExtensionGrant, type ProductConfig, uploadKindsFit } from '@buffcore/config';
import { configTokens, literalString, type Token } from './config-tokens.ts';
import type { Grants } from './grants.ts';
import { t } from './steps.ts';

const unreadable = (part: string) => (): never => {
  throw new Error(t('extension.config.literal', { part }));
};

interface Field {
  start: number;
  end: number;
  value: Token[];
}

function fields(object: Token | undefined, refuse: () => never): Map<string, Field> {
  if (object?.text !== '{' || !object.children) refuse();
  const tokens = object.children;
  const result = new Map<string, Field>();
  let at = 0;
  while (at < tokens.length) {
    const key = tokens[at];
    if (!key || tokens[at + 1]?.text !== ':') refuse();
    if (key.text.startsWith('\x60')) refuse();
    const name = /^[a-z_$][\w$]*$/i.test(key.text) ? key.text : literalString(key.text, refuse);
    if (name === '__proto__' || result.has(name)) refuse();
    const start = at + 2;
    at = start;
    while (at < tokens.length && tokens[at]?.text !== ',') at++;
    const value = tokens.slice(start, at);
    const last = value.at(-1);
    if (!last) refuse();
    result.set(name, { start: key.start, end: last.end, value });
    at++;
  }
  return result;
}

function single(field: Field | undefined, refuse: () => never): Token {
  const [token, more] = field?.value ?? [];
  if (!token || more) refuse();
  return token;
}

function string(field: Field | undefined, path: string): string {
  const refuse = unreadable(path);
  return literalString(single(field, refuse).text, refuse);
}

/** Only the direct default export is read, either a literal object or defineProduct's argument. */
export function configObject(text: string) {
  const refuse: () => never = unreadable('export default');
  const tokens = configTokens(text, refuse);
  const at = tokens.findIndex(
    (token, i) => token.text === 'export' && tokens[i + 1]?.text === 'default',
  );
  if (at < 0) refuse();
  const [value, call, end, extra] = tokens.slice(at + 2);
  const defined = value?.text === 'defineProduct' && call?.text === '(';
  const object = defined ? call.children?.[0] : value;
  const tail = defined ? end : call;
  if (!object || (tail && tail.text !== ';') || (defined ? extra : end)) refuse();
  if (defined && call.children?.slice(1).some((token, i) => i !== 0 || token.text !== ','))
    refuse();
  return { object, fields: fields(object, refuse) };
}

function strings(field: Field, refuse: () => never): string[] {
  const array = single(field, refuse);
  if (array.text !== '[' || !array.children) refuse();
  return array.children.flatMap((token, i) => {
    if (i % 2 === 0) return [literalString(token.text, refuse)];
    if (token.text !== ',') refuse();
    return [];
  });
}

/** Grants as written in the config, including permissions on entries that will be kept. */
export function literalGrants(config: Map<string, Field>): Grants {
  const extension = config.get('extensions');
  if (!extension) return {};
  const refuse = unreadable('extensions');
  return Object.fromEntries(
    [...fields(single(extension, refuse), refuse)].map(([key, entry]) => {
      if (!/^[a-z][a-z0-9]*$/.test(key)) refuse();
      const path = `extensions.${key}`;
      const grantRefusal = unreadable(path);
      const grant = fields(single(entry, grantRefusal), grantRefusal);
      const packagePath = `${path}.package`;
      const name = string(grant.get('package'), packagePath);
      if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(name)) unreadable(packagePath)();
      const lists = Object.fromEntries(
        [...grant].flatMap(([part, value]) => {
          if (part === 'package') return [];
          if (part !== 'reads' && part !== 'hosts' && part !== 'places' && part !== 'uploads')
            refuse();
          const unreadableList = unreadable(`${path}.${part}`);
          const list = strings(value, unreadableList);
          if (part === 'uploads' && !uploadKindsFit(list)) unreadableList();
          return [[part, list]];
        }),
      ) as Omit<ExtensionGrant, 'package'>;
      return [key, { package: name, ...lists }];
    }),
  );
}

export async function readEditConfig(root: string) {
  const file = await readFile(join(root, 'buffcore.config.ts'), 'utf8').catch(
    unreadable('export default'),
  );
  const { fields: config } = configObject(file);
  return {
    grants: literalGrants(config),
    /** The product's own name, as its config writes it. */
    name: () => string(config.get('name'), 'name'),
    catalog: (): Pick<ProductConfig, 'buffcore' | 'catalog'> => {
      const buffcore = string(config.get('buffcore'), 'buffcore');
      const node = config.get('catalog');
      if (!node) return { buffcore };
      const refuse = unreadable('catalog');
      const catalog = fields(single(node, refuse), refuse);
      const url = string(catalog.get('url'), 'catalog.url');
      const key = string(catalog.get('key'), 'catalog.key');
      return { buffcore, catalog: { url, key } };
    },
  };
}
