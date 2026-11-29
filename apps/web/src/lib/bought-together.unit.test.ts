import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ keys: [] as string[], tags: [] as string[][], reads: 0 }));

vi.mock('next/cache', () => ({
  unstable_cache:
    <T>(fn: () => Promise<T>, key: string[], options: { tags: string[] }) =>
    async (): Promise<T> => {
      state.keys.push(key.join('|'));
      state.tags.push(options.tags);
      return await fn();
    },
}));
vi.mock('react', () => ({ cache: <T>(fn: T) => fn }));
vi.mock('./db', () => ({ getDb: () => Promise.resolve({}) }));
vi.mock('@store/core/catalog', () => ({}));
vi.mock('@store/core/pairs', () => ({
  listBoughtTogether: () => {
    state.reads += 1;
    return Promise.resolve([]);
  },
}));

const { getCachedBoughtTogether } = await import('./catalog');

beforeEach(() => {
  state.keys = [];
  state.tags = [];
  state.reads = 0;
});

const SRC = join(import.meta.dirname, '..');
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), 'utf8');

describe('bought together on the product page', () => {
  it('the cache key is the loaded product id and the locale, tagged with the product', async () => {
    await getCachedBoughtTogether('00000000-0000-4000-8000-000000000001', 'en');
    expect(state.keys).toEqual(['bought-together|00000000-0000-4000-8000-000000000001|en']);
    expect(state.tags).toEqual([['product:00000000-0000-4000-8000-000000000001']]);
    expect(state.reads).toBe(1);
  });

  it('the page reads the cached partners of the loaded product, nothing about the visitor, and never aggregates', () => {
    const page = read('app', '[locale]', 'product', '[slug]', 'page.tsx').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    expect(page).toContain('getCachedBoughtTogether(product.id, locale)');
    expect(page).not.toMatch(/cookies\(|headers\(|session|x-forwarded|userAgent|searchParams/i);
    expect(page).not.toContain('listBoughtTogether');
    for (const file of [
      read('lib', 'catalog.ts'),
      read('app', '[locale]', 'product', '[slug]', 'page.tsx'),
    ]) {
      expect(file).not.toContain('refreshProductPairs');
    }
  });
});
