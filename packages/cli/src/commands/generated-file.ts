import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

export async function generatedFileMatches(file: string, text: string): Promise<boolean> {
  return existsSync(file) && (await readFile(file, 'utf8')) === text;
}

export async function writeGeneratedFile(file: string, text: string): Promise<void> {
  if (!(await generatedFileMatches(file, text))) await writeFile(file, text);
}
