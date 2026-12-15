import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../artifacts/screenshots/', import.meta.url));

export function screenshotPath(group, filename) {
  if (/[/\\]/.test(filename)) throw new Error(`Expected a screenshot filename: ${filename}`);
  const directory = join(root, group);
  mkdirSync(directory, { recursive: true });
  return join(directory, filename);
}
