import { describe, expect, it } from 'vitest';

import { sanitizeHtml } from './rich-text';
import { applyAutoLinks } from './auto-links';

const bra = { keyword: 'bra', targetPath: '/category/bras' };
const lace = { keyword: 'lace bra', targetPath: '/product/lace-bra' };
const link = (href: string, text: string) => `<a href="${href}">${text}</a>`;

describe('applyAutoLinks', () => {
  it('links the first whole-word occurrence once, case-insensitively, keeping the page text', () => {
    expect(applyAutoLinks('<p>A Bra fits. Another bra too.</p>', [bra], 'en')).toBe(
      `<p>A ${link('/en/category/bras', 'Bra')} fits. Another bra too.</p>`,
    );
    expect(
      applyAutoLinks(
        '<p>Бюстгальтер тут.</p>',
        [{ keyword: 'бюстгальтер', targetPath: '/category/bras' }],
        'uk',
      ),
    ).toBe(`<p>${link('/category/bras', 'Бюстгальтер')} тут.</p>`);
  });

  it('whole words only: not inside a longer word, an entity or a number', () => {
    expect(applyAutoLinks('<p>brass bras embrace</p>', [bra], 'en')).toBe(
      '<p>brass bras embrace</p>',
    );
    expect(
      applyAutoLinks(
        '<p>Tom &amp; amp &lt; lt</p>',
        [
          { keyword: 'amp', targetPath: '/category/x' },
          { keyword: 'lt', targetPath: '/category/y' },
        ],
        'en',
      ),
    ).toBe(
      `<p>Tom &amp; ${link('/en/category/x', 'amp')} &lt; ${link('/en/category/y', 'lt')}</p>`,
    );
  });

  it('never inside a link, a heading or a quote, and never across tags', () => {
    const html =
      '<h2>Bra guide</h2><blockquote>a bra</blockquote><p><a href="/x">bra</a> and <strong>br</strong>a</p>';
    expect(applyAutoLinks(html, [bra], 'en')).toBe(html);
  });

  it('at most three links per page, longest keyword first, each keyword once', () => {
    const keywords = ['one', 'two', 'three', 'four'].map((keyword) => ({
      keyword,
      targetPath: `/category/${keyword}`,
    }));
    const out = applyAutoLinks('<p>one two three four one</p>', keywords, 'en');
    expect(out.match(/<a /g)).toHaveLength(3);
    expect(out).toContain(link('/en/category/three', 'three'));
    expect(applyAutoLinks('<p>a lace bra here</p>', [bra, lace], 'en')).toBe(
      `<p>a ${link('/en/product/lace-bra', 'lace bra')} here</p>`,
    );
  });

  it('the links come from the table and the language; hostile text stays inert and the result survives the sanitiser', () => {
    const html = sanitizeHtml(
      '<p>x &lt;script&gt;alert(1)&lt;/script&gt; bra "quoted" &amp; more</p>',
    );
    const out = applyAutoLinks(html, [bra], 'uk');
    expect(out).toContain(link('/category/bras', 'bra'));
    expect(out).not.toMatch(/<script/i);
    // The page renders through the sanitiser once more: the link survives it (it adds its own `rel`), nothing else appears.
    expect(sanitizeHtml(out)).toContain('href="/category/bras"');
    expect(sanitizeHtml(out)).not.toMatch(/<script/i);
    // A keyword table row can only carry a path of this shop; a hostile path is the database's to refuse, and here it is still a local path.
    expect(
      applyAutoLinks('<p>bra</p>', [{ keyword: 'bra', targetPath: '/category/bras' }], 'en'),
    ).toContain('href="/en/category/bras"');
  });

  it('is a pure function: the same input is the same output, and an empty table changes nothing', () => {
    const html = '<p>a bra and a lace bra</p>';
    expect(applyAutoLinks(html, [bra, lace], 'en')).toBe(applyAutoLinks(html, [lace, bra], 'en'));
    expect(applyAutoLinks(html, [], 'en')).toBe(html);
  });
});
