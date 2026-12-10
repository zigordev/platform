import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = readFileSync(join(root, 'docs/catalog.md'), 'utf8');

function services(file: string): string[] {
  const names: string[] = [];
  let inside = false;
  for (const line of readFileSync(join(root, file), 'utf8').split('\n')) {
    if (/^services:\s*$/.test(line)) {
      inside = true;
      continue;
    }
    if (/^\S/.test(line)) {
      inside = false;
    }
    const name = /^ {2}([a-z0-9-]+):\s*$/.exec(line)?.[1];
    if (inside && name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

function visible(folder: string): string[] {
  return readdirSync(join(root, folder)).filter((name) => !name.startsWith('.'));
}

describe('the catalog of what runs where', () => {
  it.each(['stack/compose.yaml', 'stack/compose.local.yaml', 'stack/compose.production.yaml'])(
    'names every service of %s',
    (file) => {
      const names = services(file);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        expect(catalog, name).toContain(`\`${name}\``);
      }
    }
  );

  it('names every product', () => {
    const products = Object.keys(
      JSON.parse(readFileSync(join(root, 'infra/products.json'), 'utf8')) as Record<string, unknown>
    );
    expect(products.length).toBeGreaterThan(0);
    for (const product of products) {
      expect(catalog, product).toContain(`\`${product}\``);
      expect(catalog, product).toContain(`https://${product}.zigordev.com`);
    }
  });

  it('names every unit of the host', () => {
    const units = visible('host/root/etc/systemd/system');
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) {
      expect(catalog, unit).toContain(`\`${unit}\``);
    }
  });

  it('names every stack in infra', () => {
    const stacks = visible('infra').filter((name) =>
      statSync(join(root, 'infra', name)).isDirectory()
    );
    expect(stacks.length).toBeGreaterThan(0);
    for (const stack of stacks) {
      expect(catalog, stack).toContain(`\`infra/${stack}\``);
    }
  });
});
