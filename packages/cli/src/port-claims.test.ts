import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { create } from './commands/create.ts';
import { selectBlock } from './commands/create-block.ts';
import {
  claimBlock,
  claimedBlocks,
  configHome,
  folderBlock,
  readClaims,
} from './commands/port-claims.ts';

vi.unmock('./commands/port-claims.ts');

const folders: string[] = [];
function temp() {
  const folder = mkdtempSync(join(tmpdir(), 'buffcore-claims-'));
  folders.push(folder);
  return folder;
}
afterEach(() => {
  for (const folder of folders.splice(0)) {
    if (!folder.startsWith(join(tmpdir(), 'buffcore-claims-'))) throw new Error('Unexpected path');
    rmSync(folder, { recursive: true, force: true });
  }
});
function product(parent: string, name: string, env: string, file = '.env.example') {
  const folder = join(parent, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'buffcore.config.ts'), 'export default {};\n');
  writeFileSync(join(folder, file), env);
  return folder;
}
const free = async () => true;

it('skips blocks that sibling products and the list claim, while their ports are free', async () => {
  const parent = temp();
  const home = temp();
  product(parent, 'notes', 'APE_ENV=development\r\nAPE_API_PORT=4400\r\n');
  product(parent, 'shop', 'APE_API_PORT=4500\n', '.env');
  // A folder without buffcore.config.ts is not a product.
  mkdirSync(join(parent, 'other'));
  writeFileSync(join(parent, 'other/.env.example'), 'APE_API_PORT=4600\n');
  const elsewhere = product(temp(), 'far', 'APE_API_PORT=4700\n');
  await claimBlock(elsewhere, '47', home);
  const target = join(parent, 'next');
  const claimed = claimedBlocks(target, home);
  expect([...claimed].sort()).toEqual(['44', '45', '47']);
  expect(await selectBlock(undefined, free, claimed)).toBe('46');
  // A block the person names is still theirs to take.
  expect(await selectBlock('44', free, claimed)).toBe('44');
});

it('keeps the list fail-soft: unreadable or malformed claims are today’s choice', async () => {
  const home = temp();
  expect(readClaims(join(home, 'missing'))).toEqual({});
  writeFileSync(join(home, 'ports.json'), '{ not json');
  expect(readClaims(home)).toEqual({});
  writeFileSync(join(home, 'ports.json'), JSON.stringify({ blocks: { '/a': 'x', '/b': 99 } }));
  expect(readClaims(home)).toEqual({});
  expect(await selectBlock(undefined, free, claimedBlocks(join(temp(), 'new'), home))).toBe('44');
  // A list that cannot be written never fails the command.
  const file = join(temp(), 'a-file');
  writeFileSync(file, '');
  await expect(claimBlock(temp(), '44', file)).resolves.toBeUndefined();
});

it('records one block per folder, drops folders that are gone, and never claims for itself', async () => {
  const home = temp();
  const notes = product(temp(), 'notes', 'APE_API_PORT=4400\n');
  await claimBlock(notes, '44', home);
  await claimBlock(join(temp(), 'gone', 'away'), '45', home);
  rmSync(join(folders.at(-1) as string, 'gone'), { recursive: true, force: true });
  await claimBlock(notes, '48', home);
  const claims = JSON.parse(readFileSync(join(home, 'ports.json'), 'utf8')).blocks;
  expect(Object.values(claims)).toEqual([48]);
  // A product's own claim (ape dev in it, or create --here) never moves it.
  expect(claimedBlocks(notes, home).has('48')).toBe(false);
  expect(folderBlock(notes)).toBe('44');
});

it('uses APE_CONFIG_HOME, else the platform’s config folder', () => {
  expect(configHome({ APE_CONFIG_HOME: '/tmp/x' })).toBe('/tmp/x');
  const home = configHome({ APPDATA: 'C:UsersaAppDataRoaming', XDG_CONFIG_HOME: '/xdg' });
  expect(home).toBe(
    process.platform === 'win32'
      ? join('C:UsersaAppDataRoaming', 'buffcore')
      : join('/xdg', 'buffcore'),
  );
  // The tests themselves never use the real one.
  expect(configHome()).toContain('buffcore-cli-tests-');
});

it('create skips a claimed block and claims the one it chose', async () => {
  const parent = temp();
  product(parent, 'notes', 'APE_API_PORT=4400\n');
  const claim = vi.fn(async () => {});
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await create('next', { cwd: parent, json: true }, undefined, async () => true, {
    claimed: (target) => claimedBlocks(target, temp()),
    claim,
  });
  const result = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
  log.mockRestore();
  expect(result.block).toBe('45');
  expect(claim).toHaveBeenCalledExactlyOnceWith(join(parent, 'next'), '45');
});

it('removes its half-written copy when the list cannot be renamed into place', async () => {
  const home = temp();
  mkdirSync(join(home, 'ports.json'));
  writeFileSync(join(home, 'ports.json', 'inside'), '');
  await expect(claimBlock(temp(), '44', home)).resolves.toBeUndefined();
  expect(readdirSync(home)).toEqual(['ports.json']);
});

it('skips a linked .env and reads the folder’s .env.example instead', () => {
  const parent = temp();
  const elsewhere = join(temp(), 'other.env');
  writeFileSync(elsewhere, 'APE_API_PORT=4700\n');
  const folder = product(parent, 'linked', 'APE_API_PORT=4500\n');
  try {
    symlinkSync(elsewhere, join(folder, '.env'), 'file');
  } catch {
    return; // This computer may not allow links without extra rights.
  }
  expect(folderBlock(folder)).toBe('45');
});
