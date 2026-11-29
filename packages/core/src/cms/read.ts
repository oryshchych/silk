/**
 * CMS reads. The PUBLIC reads return only what the storefront renders; a page is visible only while active and with a body in the
 * language asked. The body is Markdown at rest, rendered and sanitised here at read time (the same renderer as the blog). Keywords for
 * automatic links are returned only when their target is live right now.
 */
import { sql } from 'drizzle-orm';

import type { Reader } from '@store/db/types';
import {
  adminPageDto,
  adminPageRowDto,
  linkKeywordDto,
  publicPageDto,
  type AdminPageDto,
  type AdminPageRowDto,
  type LinkKeywordDto,
  type PublicPageDto,
} from '@store/shared/dto/cms';
import { serialize } from '@store/shared/dto/serialize';
import type { AutoLinkKeyword } from '@store/shared/auto-links';

import { renderPostBody } from '../blog/read.ts';

type Row = Record<string, unknown>;
type Locale = 'uk' | 'en';

const iso = (value: unknown): string | null => {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? new Date(value).toISOString() : null;
};
const col = (locale: Locale, name: 'title' | 'content' | 'meta_title' | 'meta_description') =>
  sql.raw(`p.${name}_${locale}`);
const visible = (locale: Locale) =>
  sql`p.is_active AND btrim(coalesce(${col(locale, 'content')}, '')) <> ''`;

export const renderPageBody = renderPostBody;

export async function getPublishedPage(
  reader: Reader,
  slug: string,
  locale: Locale,
): Promise<PublicPageDto | null> {
  const rows = await reader.execute<Row>(
    sql`SELECT p.slug, ${col(locale, 'title')} AS title, ${col(locale, 'content')} AS content, p.updated_at,
               ${col(locale, 'meta_title')} AS meta_title, ${col(locale, 'meta_description')} AS meta_description, p.noindex,
               (btrim(coalesce(p.content_uk, '')) <> '') AS has_uk, (btrim(coalesce(p.content_en, '')) <> '') AS has_en
          FROM pages p WHERE p.slug = ${slug} AND ${visible(locale)}`,
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  return serialize(publicPageDto, {
    slug: row['slug'],
    title: row['title'],
    bodyHtml: renderPageBody(typeof row['content'] === 'string' ? row['content'] : ''),
    updatedAt: iso(row['updated_at']),
    metaTitle: row['meta_title'],
    metaDescription: row['meta_description'],
    noindex: row['noindex'],
    locales: [...(row['has_uk'] === true ? ['uk'] : []), ...(row['has_en'] === true ? ['en'] : [])],
  });
}

/** `locale:slug` of every visible page: what the proxy gate admits. */
export async function listPageGateKeys(reader: Reader): Promise<string[]> {
  const out: string[] = [];
  for (const locale of ['uk', 'en'] as const) {
    const rows = await reader.execute<{ slug: string }>(
      sql`SELECT p.slug FROM pages p WHERE ${visible(locale)} LIMIT 2000`, // a bound, not a feature
    );
    out.push(...rows.rows.map((row) => `${locale}:${row.slug}`));
  }
  return out;
}

/** The pages for the sitemap: slug, last change, the languages it is visible in, and whether it asks not to be indexed. */
export async function listPagesForSitemap(
  reader: Reader,
): Promise<{ slug: string; lastmod: Date; locales: Locale[] }[]> {
  const rows = await reader.execute<{
    slug: string;
    lastmod: Date;
    has_uk: boolean;
    has_en: boolean;
  }>(
    sql`SELECT p.slug, p.updated_at AS lastmod, (${visible('uk')}) AS has_uk, (${visible('en')}) AS has_en
          FROM pages p WHERE NOT p.noindex AND ((${visible('uk')}) OR (${visible('en')}))
         ORDER BY p.slug LIMIT 2000`,
  );
  return rows.rows.map((row) => ({
    slug: row.slug,
    lastmod: new Date(row.lastmod),
    locales: [...(row.has_uk ? (['uk'] as const) : []), ...(row.has_en ? (['en'] as const) : [])],
  }));
}

const ADMIN_COLUMNS = sql`p.*, (btrim(coalesce(p.content_uk, '')) <> '') AS has_uk, (btrim(coalesce(p.content_en, '')) <> '') AS has_en`;
const toAdminRow = (row: Row): Record<string, unknown> => ({
  id: row['id'],
  slug: row['slug'],
  titleUk: row['title_uk'],
  titleEn: row['title_en'],
  isActive: row['is_active'],
  hasUk: row['has_uk'],
  hasEn: row['has_en'],
  updatedAt: iso(row['updated_at']),
});

export async function listPagesAdmin(reader: Reader): Promise<AdminPageRowDto[]> {
  const rows = await reader.execute<Row>(
    sql`SELECT ${ADMIN_COLUMNS} FROM pages p ORDER BY p.slug LIMIT 200`,
  );
  return rows.rows.map((row) => serialize(adminPageRowDto, toAdminRow(row)));
}

export async function getPageAdmin(reader: Reader, id: string): Promise<AdminPageDto | null> {
  const rows = await reader.execute<Row>(
    sql`SELECT ${ADMIN_COLUMNS} FROM pages p WHERE p.id = ${id}::uuid`,
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  return serialize(adminPageDto, {
    ...toAdminRow(row),
    contentUk: row['content_uk'],
    contentEn: row['content_en'],
    metaTitleUk: row['meta_title_uk'],
    metaTitleEn: row['meta_title_en'],
    metaDescriptionUk: row['meta_description_uk'],
    metaDescriptionEn: row['meta_description_en'],
    noindex: row['noindex'],
  });
}

const TARGET_LIVE = sql`CASE split_part(k.target_path, '/', 2)
  WHEN 'product' THEN EXISTS (SELECT 1 FROM products pr WHERE pr.slug = split_part(k.target_path, '/', 3)
        AND pr.is_active AND pr.published_at IS NOT NULL AND pr.published_at <= now())
  ELSE EXISTS (SELECT 1 FROM categories c WHERE c.slug = split_part(k.target_path, '/', 3) AND c.is_active) END`;

/** Keywords of one language to apply to a page right now: active, and only those whose target is live (a hidden product gets no link). */
export async function listActiveKeywords(
  reader: Reader,
  locale: Locale,
): Promise<AutoLinkKeyword[]> {
  const rows = await reader.execute<{ keyword: string; target_path: string }>(
    sql`SELECT k.keyword, k.target_path FROM link_keywords k
         WHERE k.locale = ${locale} AND k.is_active AND ${TARGET_LIVE}
         ORDER BY length(k.keyword) DESC, k.keyword LIMIT 200`,
  );
  return rows.rows.map((row) => ({ keyword: row.keyword, targetPath: row.target_path }));
}

export async function listKeywordsAdmin(reader: Reader): Promise<LinkKeywordDto[]> {
  const rows = await reader.execute<Row>(
    sql`SELECT k.id, k.locale, k.keyword, k.target_path, k.is_active, (${TARGET_LIVE}) AS target_live
          FROM link_keywords k ORDER BY k.locale, lower(k.keyword) LIMIT 200`,
  );
  return rows.rows.map((row) =>
    serialize(linkKeywordDto, {
      id: row['id'],
      locale: row['locale'],
      keyword: row['keyword'],
      targetPath: row['target_path'],
      isActive: row['is_active'],
      targetLive: row['target_live'],
    }),
  );
}
