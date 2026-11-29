/**
 * CMS pages and automatic-link keywords on real Postgres (phase 11, E2): a page is visible per language only when it is active and has
 * text in that language, the address is set once and unique under a race, the audit diff never holds the text, a keyword may point
 * only at a product or category that is shown (checked when saved AND when applied), and the table is bounded.
 */
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DbHandle } from '@store/db/client';

import { MAX_LINK_KEYWORDS } from '@store/shared/cms';

import {
  CmsEmptyError,
  CmsSlugTakenError,
  KeywordNotFoundError,
  KeywordTakenError,
  KeywordTargetError,
  TooManyKeywordsError,
  createKeyword,
  createPage,
  deleteKeyword,
  deletePage,
  getPublishedPage,
  keywordCreateSchema,
  listActiveKeywords,
  listKeywordsAdmin,
  listPageGateKeys,
  listPagesForSitemap,
  pageCreateSchema,
  pageUpdateSchema,
  updatePage,
} from '../src/cms/index.ts';
import { Barrier } from './barrier.ts';
import { addProduct, seedDictionaries, type CatalogIds } from './content-fixture.ts';
import { createWorld, type TestWorld } from './fixtures.ts';

let world: TestWorld;
let admin: DbHandle;

beforeEach(async () => {
  world = await createWorld();
  admin = world.connect(4);
});
afterEach(async () => {
  await world.close();
});

const form = (overrides: Record<string, unknown> = {}) => ({
  slug: 'delivery-tips',
  titleUk: 'Поради',
  titleEn: 'Tips',
  contentUk: '## Доставка\n\nПишіть **вчасно**.',
  contentEn: '## Delivery\n\nWrite **early**.',
  metaTitleUk: '',
  metaTitleEn: '',
  metaDescriptionUk: '',
  metaDescriptionEn: '',
  noindex: false,
  isActive: true,
  ...overrides,
});
const create = async (overrides: Record<string, unknown> = {}) =>
  await admin.db.transaction(
    async (tx) => await createPage(tx, pageCreateSchema.parse(form(overrides))),
  );
const update = async (id: string, overrides: Record<string, unknown> = {}) => {
  const rest: Record<string, unknown> = form(overrides);
  delete rest['slug'];
  return await admin.db.transaction(
    async (tx) => await updatePage(tx, pageUpdateSchema.parse({ ...rest, id })),
  );
};
const seed = async (): Promise<CatalogIds> =>
  await admin.db.transaction(async (tx) => await seedDictionaries(tx, '-t'));
const addKeyword = async (input: Record<string, unknown>) =>
  await admin.db.transaction(
    async (tx) => await createKeyword(tx, keywordCreateSchema.parse(input)),
  );

describe('pages', () => {
  it('a hidden page and a page with no text in a language are invisible in it; the sitemap lists only indexable languages', async () => {
    await create({ slug: 'hidden', isActive: false });
    await create({ slug: 'uk-only', contentEn: '' });
    await create({ slug: 'no-index', noindex: true });
    expect(await getPublishedPage(admin.db, 'hidden', 'uk')).toBeNull();
    expect(await getPublishedPage(admin.db, 'uk-only', 'en')).toBeNull();
    const ukOnly = await getPublishedPage(admin.db, 'uk-only', 'uk');
    expect(ukOnly).toMatchObject({ title: 'Поради', locales: ['uk'] });
    expect(ukOnly?.bodyHtml).toContain('<strong>вчасно</strong>');
    expect((await listPageGateKeys(admin.db)).sort()).toEqual([
      'en:no-index',
      'uk:no-index',
      'uk:uk-only',
    ]);
    expect((await listPagesForSitemap(admin.db)).map((p) => [p.slug, p.locales])).toEqual([
      ['uk-only', ['uk']],
    ]);
  });

  it('the body is sanitised when read: a script and an event handler never reach the page', async () => {
    await create({
      slug: 'evil',
      contentUk: '<script>alert(1)</script>[x](javascript:alert(1)) <img src=x onerror=alert(1)>',
    });
    const page = await getPublishedPage(admin.db, 'evil', 'uk');
    expect(page?.bodyHtml).not.toMatch(/<script|<img|href="javascript/i);
  });

  it('an active page needs text; the address is unique, also under a race', async () => {
    await expect(create({ contentUk: '', contentEn: '  ' })).rejects.toBeInstanceOf(CmsEmptyError);
    const page = await create({ slug: 'one', isActive: false });
    await expect(update(page.id, { contentUk: '', contentEn: '' })).rejects.toBeInstanceOf(
      CmsEmptyError,
    );
    await expect(
      update(page.id, { contentUk: '', contentEn: '', isActive: false }),
    ).resolves.toMatchObject({ changed: true });
    const other = world.connect(2);
    {
      const gate = new Barrier(2);
      const attempt = async (db: DbHandle) =>
        await db.db.transaction(async (tx) => {
          await gate.wait();
          return await createPage(tx, pageCreateSchema.parse(form({ slug: 'race' })));
        });
      const results = await Promise.allSettled([attempt(admin), attempt(other)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected');
      expect(lost?.status === 'rejected' && lost.reason).toBeInstanceOf(CmsSlugTakenError);
    }
  });

  it('the audit diff holds both titles but the text only as "changed"; no change means no diff; delete frees the address', async () => {
    const page = await create();
    expect((await update(page.id)).changed).toBe(false);
    const changed = await update(page.id, { titleEn: 'New tips', contentUk: 'SECRET new text' });
    expect(changed.changed).toBe(true);
    expect(changed.diff).toEqual({ titleEn: ['Tips', 'New tips'], contentUk: 'changed' });
    expect(JSON.stringify(changed.diff)).not.toContain('SECRET');
    await admin.db.transaction(async (tx) => await deletePage(tx, page.id));
    await expect(create()).resolves.toMatchObject({ slug: 'delivery-tips' });
  });
});

describe('keywords', () => {
  it('only a product or a category that is shown can be a target, checked when saved and when applied', async () => {
    const ids = await seed();
    const productId = await admin.db.transaction(
      async (tx) => await addProduct(tx, ids, { key: 'a', categoryId: ids.categoryId, stock: 3 }),
    );
    await expect(
      addKeyword({ locale: 'uk', keyword: 'бра', targetPath: '/category/hidden-cat-t' }),
    ).rejects.toBeInstanceOf(KeywordTargetError);
    await expect(
      addKeyword({ locale: 'uk', keyword: 'бра', targetPath: '/product/nope' }),
    ).rejects.toBeInstanceOf(KeywordTargetError);
    await addKeyword({ locale: 'uk', keyword: 'бра', targetPath: '/product/item-a' });
    await addKeyword({ locale: 'uk', keyword: 'каталог', targetPath: '/category/ready-cat-t' });
    expect((await listActiveKeywords(admin.db, 'uk')).map((k) => k.keyword)).toEqual([
      'каталог',
      'бра',
    ]);
    expect(await listActiveKeywords(admin.db, 'en')).toEqual([]);
    // The product is hidden later: the keyword stays in the table but is not applied, and the admin sees why.
    await admin.db.execute(sql`UPDATE products SET is_active = false WHERE id = ${productId}`);
    expect((await listActiveKeywords(admin.db, 'uk')).map((k) => k.keyword)).toEqual(['каталог']);
    const listed = await listKeywordsAdmin(admin.db);
    expect(listed.find((k) => k.keyword === 'бра')?.targetLive).toBe(false);
    expect(listed.find((k) => k.keyword === 'каталог')?.targetLive).toBe(true);
  });

  it('a keyword is unique per language ignoring case; delete of a missing one fails; the table is bounded', async () => {
    await seed();
    await addKeyword({ locale: 'en', keyword: 'Bra', targetPath: '/category/ready-cat-t' });
    await expect(
      addKeyword({ locale: 'en', keyword: 'BRA', targetPath: '/category/ready-cat-t' }),
    ).rejects.toBeInstanceOf(KeywordTakenError);
    await addKeyword({ locale: 'uk', keyword: 'Bra', targetPath: '/category/ready-cat-t' });
    await expect(
      admin.db.transaction(async (tx) => {
        await deleteKeyword(tx, '00000000-0000-4000-8000-000000000001');
      }),
    ).rejects.toBeInstanceOf(KeywordNotFoundError);
    await admin.db.execute(
      sql`INSERT INTO link_keywords (locale, keyword, target_path)
          SELECT 'en', 'word' || n, '/category/ready-cat-t' FROM generate_series(1, ${MAX_LINK_KEYWORDS - 2}) n`,
    );
    await expect(
      addKeyword({ locale: 'en', keyword: 'one more', targetPath: '/category/ready-cat-t' }),
    ).rejects.toBeInstanceOf(TooManyKeywordsError);
  });

  it('the input is an allowlist: markup, a foreign host and a path outside the shop are refused', () => {
    for (const keyword of ['<b>x</b>', 'a&b', 'x', ' a ']) {
      const parsed = keywordCreateSchema.safeParse({
        locale: 'uk',
        keyword,
        targetPath: '/category/a',
      });
      expect(parsed.success && parsed.data.keyword === keyword, keyword).toBe(false);
    }
    for (const targetPath of [
      'https://evil.test/',
      '//evil.test',
      '/legal/terms',
      '/product/UP',
      'javascript:1',
    ]) {
      expect(
        keywordCreateSchema.safeParse({ locale: 'uk', keyword: 'ok', targetPath }).success,
        targetPath,
      ).toBe(false);
    }
  });
});
