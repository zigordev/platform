import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { model } from '../stack/test/model.ts';

interface Product {
  readonly deploy?: unknown;
  readonly memory?: number;
}

const measured: Readonly<Record<string, number>> = { 't4g.medium': 3823 };

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const products = Object.entries(
  JSON.parse(read('infra/products.json')) as Record<string, Product>
).filter(([, { deploy }]) => deploy !== undefined);
const size = /^ *instance_type += "([^"]+)"$/m.exec(read('infra/host/locals.tf'))?.[1] ?? '';
const memory = measured[size] ?? 0;
const shared = Object.values(model(['compose.yaml', 'compose.production.yaml']).services)
  .filter(({ labels }) => labels?.['com.zigordev.job'] === undefined)
  .reduce((sum, { mem_limit }) => sum + Number(mem_limit) / 1024 ** 2, 0);
const own = products.reduce((sum, [, product]) => sum + (product.memory ?? 0), 0);
const said = (mebibytes: number): string => `${mebibytes.toLocaleString('en-US')} MiB`;

describe("the host's memory", () => {
  it('is known for the size of the host', () => {
    expect(memory, `this test does not know how much memory a ${size} has`).toBeGreaterThan(0);
  });

  it.each(products)('counts the limits of %s, which deploys to it', (name, product) => {
    expect(
      Number.isInteger(product.memory) && Number(product.memory) > 0,
      `${name} says no "memory" in infra/products.json: the mem_limit of its containers that stay up, added up in MiB`
    ).toBe(true);
  });

  it('holds the limits of everything that stays up on it', () => {
    expect(
      shared + own,
      `the memory limits come to ${said(shared + own)}, and a ${size} has ${said(memory)}. The owner chooses: smaller limits, or the next size`
    ).toBeLessThanOrEqual(memory);
  });

  it('stands in the catalog as it is', () => {
    expect(read('docs/catalog.md')).toContain(
      `The shared services may use ${said(shared)} and the products ${said(own)}, of the ${said(memory)} that the host has, so ${said(memory - shared - own)} are free.`
    );
  });
});
