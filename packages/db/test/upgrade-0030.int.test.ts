/**
 * The upgrade path of 0030 (CMS page rules, link keywords) over a database at 0029 holding pages the old table allowed: a bad
 * slug, an active page with no text. The migration STOPS with the exact message and the ids, rolls back completely, and once the
 * rows are fixed it applies; the new CHECKs and the keyword table then refuse each weakness.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { migrationsFolder } from '../src/migrate.ts';

const DB = 'store_upgrade_0030';

interface Journal {
  entries: { tag: string }[];
}
const withDatabase = (url: string, database: string): string => {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
};
let root: pg.Client;

async function run(upTo: string): Promise<void> {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as Journal & Record<string, unknown>;
  const keep = journal.entries.filter((entry) => entry.tag <= upTo);
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-0030-'));
  mkdirSync(join(dir, 'meta'));
  for (const entry of keep)
    cpSync(join(migrationsFolder, `${entry.tag}.sql`), join(dir, `${entry.tag}.sql`));
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: keep }));
  const migrator = new pg.Client({ connectionString: withDatabase(inject('pgMigrateUrl'), DB) });
  await migrator.connect();
  try {
    await migrate(drizzle({ client: migrator }), { migrationsFolder: dir });
  } finally {
    await migrator.end();
    rmSync(dir, { recursive: true, force: true });
  }
}

beforeAll(async () => {
  root = new pg.Client({ connectionString: inject('pgRootUrl') });
  await root.connect();
  await root.query(`DROP DATABASE IF EXISTS ${DB}`);
  await root.query(`CREATE DATABASE ${DB} OWNER store_migrate`);
});
afterAll(async () => {
  await root.query(`DROP DATABASE IF EXISTS ${DB}`);
  await root.end();
});

const MESSAGE =
  '0030: a CMS page breaks the new slug, length or active-needs-text rules; fix it by hand before migrating';

async function failure(promise: Promise<unknown>): Promise<{ message: string; detail: string }> {
  try {
    await promise;
  } catch (error) {
    const inner = (error as { cause?: unknown }).cause ?? error;
    const { message, detail } = inner as { message: string; detail?: string };
    return { message, detail: detail ?? '' };
  }
  throw new Error('the migration did not fail');
}

describe('migration 0030', () => {
  it('stops with the exact message and ids, rolls back, then applies; the rules hold', async () => {
    await run('0029_blog_tags_per_element');
    const client = new pg.Client({ connectionString: withDatabase(inject('pgRootUrl'), DB) });
    await client.connect();
    try {
      const add = async (slug: string, content: string | null, active: boolean): Promise<string> =>
        (
          await client.query<{ id: string }>(
            `INSERT INTO pages (slug, title_uk, title_en, content_uk, is_active) VALUES ($1, 'x', 'x', $2, $3) RETURNING id`,
            [slug, content, active],
          )
        ).rows[0]?.id ?? '';
      const good = await add('good-page', 'text', true);
      const bad = [
        await add('Bad Slug', 'text', true),
        await add('empty-active', null, true),
      ].sort();
      const recorded = async (): Promise<number> =>
        Number(
          (
            await client.query<{ n: string }>(
              `SELECT count(*) AS n FROM drizzle.__drizzle_migrations`,
            )
          ).rows[0]?.n,
        );
      const before = await recorded();
      const stopped = await failure(run('0030_cms_pages_link_keywords'));
      expect(stopped.message).toBe(MESSAGE);
      expect(stopped.detail.split(',').sort()).toEqual(bad);
      expect(stopped.detail).not.toContain(good);
      expect(await recorded()).toBe(before);
      await client.query(`DELETE FROM pages WHERE id = ANY($1::uuid[])`, [bad]);
      await run('0030_cms_pages_link_keywords');
      expect(await recorded()).toBe(before + 1);

      const page = (slug: string, content: string | null, active: boolean) =>
        client.query(
          `INSERT INTO pages (slug, title_uk, title_en, content_uk, is_active) VALUES ($1, 'x', 'x', $2, $3)`,
          [slug, content, active],
        );
      await expect(page('Upper', 'x', false)).rejects.toMatchObject({
        constraint: 'pages_slug_format',
      });
      await expect(page('empty', ' ', true)).rejects.toMatchObject({
        constraint: 'pages_active_has_body',
      });
      await expect(page('too-big', 'y'.repeat(100_001), false)).rejects.toMatchObject({
        constraint: 'pages_content_length',
      });
      await page('draft-empty', null, false);
      await page('s'.repeat(120), 'x', true);
      await expect(page('s'.repeat(121), 'x', true)).rejects.toMatchObject({
        constraint: 'pages_slug_format',
      });

      const keyword = (locale: string, word: string, target: string) =>
        client.query(
          `INSERT INTO link_keywords (locale, keyword, target_path) VALUES ($1, $2, $3)`,
          [locale, word, target],
        );
      await keyword('uk', 'бюстгальтер', '/category/bras');
      await keyword('en', "women's bra", '/product/lace-bra');
      await keyword('en', 'bra', '/category/bras');
      await expect(keyword('en', 'BRA', '/category/bras')).rejects.toMatchObject({
        constraint: 'link_keywords_uq',
      });
      await expect(keyword('de', 'bra', '/category/bras')).rejects.toMatchObject({
        constraint: 'link_keywords_locale',
      });
      for (const word of [
        '<b>',
        'a&b',
        ' lead',
        'trail ',
        'x',
        'a"b',
        'a\nb',
        'a'.repeat(58) + '<<',
      ]) {
        await expect(keyword('en', word, '/category/bras'), word).rejects.toMatchObject({
          constraint: 'link_keywords_keyword',
        });
      }
      for (const target of [
        'https://evil.example/',
        '//evil.example',
        '/product/UPPER',
        '/legal/terms',
        '/category/',
        '/category/a b',
        '/product/a--b',
      ]) {
        await expect(keyword('en', 'other', target), target).rejects.toMatchObject({
          constraint: 'link_keywords_target',
        });
      }
    } finally {
      await client.end();
    }
  });
});
