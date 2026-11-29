/**
 * The real CMS pages action chain against Postgres: role matrix (a manager touches nothing, refused before the input is
 * parsed), audit rows that never hold the text, the cache tags and the proxy's address set dropped after a change only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminSession, ResolvedSession } from '@store/core/auth';
import { authUsers } from '@store/db/schema';
import { createDb, type Db, type DbHandle } from '@store/db/client';
import { createTestDatabase, type TestDatabase } from '@store/db/test/db';

const USER = '00000000-0000-4000-8000-0000000000c3';
const state = vi.hoisted<{
  role: AdminSession['role'];
  handle: Db | null;
  tags: string[];
  gate: number;
}>(() => ({
  role: 'content',
  handle: null,
  tags: [],
  gate: 0,
}));

async function wired() {
  const { createAdminAction: create } = await import('../src/lib/admin/action');
  const { createRateLimiter: limiter } = await import('../src/lib/rate-limit');
  return {
    adminAction: create({
      originOk: () => Promise.resolve(true),
      session: () =>
        Promise.resolve({
          kind: 'full',
          session: { sid: 's', userId: USER, email: 'b@example.test', role: state.role },
        } satisfies ResolvedSession),
      transaction: async (fn) => {
        if (state.handle === null) throw new Error('no database');
        return await state.handle.transaction(fn);
      },
      client: () => Promise.resolve('203.0.113.9'),
      limiter: limiter({ limit: 1_000, windowMs: 60_000 }),
    }),
  };
}
vi.mock('@/lib/admin/bound-action', wired);
vi.mock('../src/lib/admin/bound-action', wired);
vi.mock('@/lib/admin/invalidate', () => ({
  updateTags: (tags: readonly string[]) => {
    state.tags.push(...tags);
  },
}));
vi.mock('@/lib/cms-gate', () => ({
  knownCmsPages: {
    invalidate: () => {
      state.gate += 1;
    },
  },
}));

const actions = await import('../src/actions/admin-pages');

let testDb: TestDatabase;
let handle: DbHandle;
beforeAll(async () => {
  testDb = await createTestDatabase();
  handle = createDb(testDb.appUrl, { max: 4 });
  state.handle = handle.db;
  await handle.db.insert(authUsers).values({ id: USER, email: 'b@example.test' });
});
afterAll(async () => {
  await handle.close();
  await testDb.drop();
});
beforeEach(() => {
  state.role = 'content';
  state.tags.length = 0;
  state.gate = 0;
});

const input = (overrides: Record<string, unknown> = {}) => ({
  slug: 'delivery-tips',
  titleUk: 'Поради',
  titleEn: 'Tips',
  contentUk: 'SECRET body text uk',
  contentEn: 'SECRET body text en',
  metaTitleUk: '',
  metaTitleEn: '',
  metaDescriptionUk: '',
  metaDescriptionEn: '',
  noindex: false,
  isActive: true,
  ...overrides,
});
const audits = async (entity: string) =>
  (
    await handle.pool.query<{ action: string; diff: unknown }>(
      `SELECT action, diff FROM audit_log WHERE entity = $1 ORDER BY created_at, id`,
      [entity],
    )
  ).rows;

describe('pages: role matrix, audit and cache', () => {
  it.each(['manager'] as const)(
    'a %s is refused before the input is parsed, with no cache drop',
    async (role) => {
      state.role = role;
      for (const call of [
        actions.createPageAction,
        actions.updatePageAction,
        actions.deletePageAction,
        actions.createKeywordAction,
        actions.deleteKeywordAction,
      ]) {
        expect(await call({ nonsense: true })).toEqual({ ok: false, code: 'FORBIDDEN' });
      }
      expect(state.tags).toEqual([]);
      expect(state.gate).toBe(0);
    },
  );

  it('content creates, edits, hides and deletes; the text is never audited; a no-op drops nothing', async () => {
    const created = await actions.createPageAction(input());
    if (!created.ok) throw new Error(created.code);
    expect(state.tags).toEqual(['pages', 'pages:delivery-tips']);
    expect(state.gate).toBe(1);
    expect(await actions.createPageAction(input())).toEqual({ ok: false, code: 'CMS_SLUG_TAKEN' });
    expect(await actions.createPageAction(input({ slug: 'Bad Slug' }))).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
    });

    state.tags.length = 0;
    const rest: Record<string, unknown> = input();
    delete rest['slug'];
    expect(await actions.updatePageAction({ ...rest, id: created.data.id })).toMatchObject({
      ok: true,
      data: { changed: false },
    });
    expect(state.tags).toEqual([]);
    expect(
      await actions.updatePageAction({ ...rest, id: created.data.id, isActive: false }),
    ).toMatchObject({ data: { changed: true } });
    expect(state.tags).toEqual(['pages', 'pages:delivery-tips']);
    expect(
      await actions.updatePageAction({
        ...rest,
        id: created.data.id,
        contentUk: '',
        contentEn: '',
        isActive: true,
      }),
    ).toEqual({ ok: false, code: 'CMS_EMPTY' });
    expect(await actions.deletePageAction({ id: created.data.id })).toMatchObject({ ok: true });
    expect(await actions.deletePageAction({ id: created.data.id })).toEqual({
      ok: false,
      code: 'CMS_NOT_FOUND',
    });

    const rows = await audits('page');
    expect(rows.map((r) => r.action)).toEqual([
      'cms.page_created',
      'cms.page_updated',
      'cms.page_deleted',
    ]);
    expect(JSON.stringify(rows)).not.toContain('SECRET');
  });
});

describe('keywords: role, target, audit, cache', () => {
  it('a keyword to a missing target is refused; a saved one drops the keyword tag only and is audited', async () => {
    const refused = await actions.createKeywordAction({
      locale: 'uk',
      keyword: 'бра',
      targetPath: '/category/nowhere',
    });
    expect(refused).toEqual({ ok: false, code: 'CMS_KEYWORD_TARGET' });
    expect(state.tags).toEqual([]);
    expect(
      await actions.createKeywordAction({
        locale: 'uk',
        keyword: 'бра',
        targetPath: 'https://evil.test/',
      }),
    ).toEqual({ ok: false, code: 'INVALID_INPUT' });

    await handle.pool.query(
      `INSERT INTO categories (slug, name_uk, name_en) VALUES ('bras', 'Бюсти', 'Bras')`,
    );
    const saved = await actions.createKeywordAction({
      locale: 'uk',
      keyword: 'бра',
      targetPath: '/category/bras',
    });
    if (!saved.ok) throw new Error(saved.code);
    expect(state.tags).toEqual(['link-keywords']);
    expect(state.gate).toBe(0);
    expect(await actions.deleteKeywordAction({ id: saved.data.id })).toMatchObject({ ok: true });
    expect(await actions.deleteKeywordAction({ id: saved.data.id })).toEqual({
      ok: false,
      code: 'CMS_KEYWORD_NOT_FOUND',
    });
    expect((await audits('link_keyword')).map((r) => r.action)).toEqual([
      'cms.keyword_created',
      'cms.keyword_deleted',
    ]);
  });
});
