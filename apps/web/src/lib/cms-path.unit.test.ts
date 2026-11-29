import { describe, expect, it } from 'vitest';

import { infoGateKey, parseInfoPath } from './cms-path';

describe('parseInfoPath', () => {
  it('reads a page and the locale', () => {
    expect(parseInfoPath('/info/delivery-tips')).toEqual({ locale: 'uk', slug: 'delivery-tips' });
    expect(parseInfoPath('/en/info/delivery-tips')).toEqual({
      locale: 'en',
      slug: 'delivery-tips',
    });
  });

  it('is null for the bare prefix, deeper paths and other pages (the proxy leaves those alone)', () => {
    for (const path of ['/info', '/en/info', '/info/', '/info/a/b', '/blog/a', '/']) {
      expect(parseInfoPath(path), path).toBeNull();
    }
  });
});

describe('infoGateKey', () => {
  it('a word of the wrong shape has no key (it never reaches the database)', () => {
    const key = (slug: string) => infoGateKey({ locale: 'uk', slug });
    expect(key('good-slug')).toBe('uk:good-slug');
    for (const slug of ['Bad', 'a b', '%2e%2e', 'a'.repeat(121), 'a--b']) {
      expect(key(slug), slug).toBeNull();
    }
  });
});
