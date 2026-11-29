import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ keys: [] as string[], tags: [] as string[][] }));

vi.mock('next/cache', () => ({
  unstable_cache:
    <T>(fn: () => Promise<T>, key: string[], options: { tags: string[] }) =>
    async (): Promise<T> => {
      state.keys.push(key.join('|'));
      state.tags.push(options.tags);
      return await fn();
    },
}));
vi.mock('./db', () => ({ getDb: () => Promise.resolve({}) }));
vi.mock('@store/core/cms', () => ({
  getPublishedPage: () => Promise.resolve(null),
  listActiveKeywords: () => Promise.resolve([]),
}));

const { getCachedKeywords, getCachedPage, pageDescription } = await import('./cms');

beforeEach(() => {
  state.keys = [];
  state.tags = [];
});

/**
 * CMS pages are the same for every visitor: nothing about the visitor may enter the page, its loader or the keyword read, and a
 * cache key is a locale plus a word the proxy gate already checked.
 */
const SRC = join(import.meta.dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });

describe('cached CMS reads', () => {
  it('keys hold only the locale and the checked slug; the tags are the page, the pages set and the keyword table', async () => {
    await getCachedPage('delivery-tips', 'en');
    await getCachedKeywords('uk');
    expect(state.keys).toEqual(['cms-page|delivery-tips|en', 'link-keywords|uk']);
    expect(state.tags).toEqual([['pages:delivery-tips', 'pages'], ['link-keywords']]);
  });
});

describe('pageDescription', () => {
  it('the editor text wins; without it the first paragraph describes the page', () => {
    const bodyHtml = '<h2>Title</h2><p>First paragraph of the page.</p><p>Second.</p>';
    expect(pageDescription({ metaDescription: 'Written', bodyHtml })).toBe('Written');
    expect(pageDescription({ metaDescription: null, bodyHtml })).toBe(
      'First paragraph of the page.',
    );
  });

  it('the page route uses it', () => {
    const page = readFileSync(join(SRC, 'app', '[locale]', 'info', '[slug]', 'page.tsx'), 'utf8');
    expect(page).toContain('description: pageDescription(page)');
  });
});

describe('CMS pages are visitor-independent', () => {
  const files = [
    join(SRC, 'lib', 'cms.ts'),
    ...sources(join(SRC, 'app', '[locale]', 'info')),
    join(SRC, 'app', '[locale]', 'blog', '[slug]', 'page.tsx'),
  ];

  it('no file reads a cookie, a header, a session or the client address', () => {
    expect(files.length).toBe(3);
    for (const file of files) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(code, file).not.toMatch(/cookies\(|headers\(|session|x-forwarded|userAgent/i);
    }
  });

  it('the page is ISR with no per-request API, and it applies the links from the cached keyword read', () => {
    const page = readFileSync(join(SRC, 'app', '[locale]', 'info', '[slug]', 'page.tsx'), 'utf8');
    expect(page).toMatch(/export const revalidate = 300/);
    expect(page).not.toMatch(/searchParams|force-dynamic/);
    expect(page).toContain('applyAutoLinks(');
    expect(page).toContain('getCachedKeywords(');
  });

  it('the blog post page applies the same links from the cached keyword read', () => {
    const post = readFileSync(join(SRC, 'app', '[locale]', 'blog', '[slug]', 'page.tsx'), 'utf8');
    expect(post).toContain('applyAutoLinks(post.bodyHtml');
    expect(post).toContain('getCachedKeywords(');
  });

  it('the proxy gates info addresses by the shape and the known set before the route', () => {
    const proxy = readFileSync(join(SRC, 'proxy.ts'), 'utf8');
    expect(proxy).toContain('knownCmsPages.has');
    expect(proxy).toContain('infoGateKey');
  });
});
