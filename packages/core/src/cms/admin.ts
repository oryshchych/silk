/**
 * CMS page and link keyword writes. Every function takes the transaction first. One writer per page at a time (an advisory lock on its
 * id; one lock for the address at creation). A page is public only while `is_active` and with text in the language asked. A keyword's target
 * must be a product that is shown or a category that is active when it is saved (the read checks again at render time, because a target can
 * be hidden later).
 */
import { eq, sql } from 'drizzle-orm';

import { linkKeywords, pages } from '@store/db/schema';
import type { Tx } from '@store/db/types';
import { MAX_LINK_KEYWORDS } from '@store/shared/cms';

import {
  CmsEmptyError,
  CmsPageNotFoundError,
  CmsSlugTakenError,
  KeywordNotFoundError,
  KeywordTakenError,
  KeywordTargetError,
  TooManyKeywordsError,
} from './errors.ts';
import type { KeywordCreateInput, PageCreateInput, PageUpdateInput } from './schemas.ts';

const hasBody = (input: { contentUk: string | null; contentEn: string | null }): boolean =>
  input.contentUk !== null || input.contentEn !== null;

export async function createPage(
  tx: Tx,
  input: PageCreateInput,
): Promise<{ id: string; slug: string }> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`page-slug:${input.slug}`}, 0))`,
  );
  if (input.isActive && !hasBody(input)) throw new CmsEmptyError();
  const inserted = await tx
    .insert(pages)
    .values({
      slug: input.slug,
      titleUk: input.titleUk,
      titleEn: input.titleEn,
      contentUk: input.contentUk,
      contentEn: input.contentEn,
      metaTitleUk: input.metaTitleUk,
      metaTitleEn: input.metaTitleEn,
      metaDescriptionUk: input.metaDescriptionUk,
      metaDescriptionEn: input.metaDescriptionEn,
      noindex: input.noindex,
      isActive: input.isActive,
    })
    .onConflictDoNothing()
    .returning({ id: pages.id, slug: pages.slug });
  const row = inserted[0];
  if (row === undefined) throw new CmsSlugTakenError();
  return row;
}

export interface PageChange {
  changed: boolean;
  slug: string;
  /** Names of the fields that changed; titles hold both values, everything else says only "changed". */
  diff: Record<string, [unknown, unknown] | 'changed'>;
}

export async function updatePage(tx: Tx, input: PageUpdateInput): Promise<PageChange> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`page:${input.id}`}, 0))`);
  const [row] = await tx.select().from(pages).where(eq(pages.id, input.id));
  if (row === undefined) throw new CmsPageNotFoundError();
  if (input.isActive && !hasBody(input)) throw new CmsEmptyError();
  const diff: PageChange['diff'] = {};
  for (const name of ['titleUk', 'titleEn'] as const)
    if (row[name] !== input[name]) diff[name] = [row[name], input[name]];
  for (const name of [
    'contentUk',
    'contentEn',
    'metaTitleUk',
    'metaTitleEn',
    'metaDescriptionUk',
    'metaDescriptionEn',
  ] as const) {
    if (row[name] !== input[name]) diff[name] = 'changed';
  }
  if (row.noindex !== input.noindex) diff['noindex'] = [row.noindex, input.noindex];
  if (row.isActive !== input.isActive) diff['isActive'] = [row.isActive, input.isActive];
  if (Object.keys(diff).length === 0) return { changed: false, slug: row.slug, diff };
  await tx
    .update(pages)
    .set({
      titleUk: input.titleUk,
      titleEn: input.titleEn,
      contentUk: input.contentUk,
      contentEn: input.contentEn,
      metaTitleUk: input.metaTitleUk,
      metaTitleEn: input.metaTitleEn,
      metaDescriptionUk: input.metaDescriptionUk,
      metaDescriptionEn: input.metaDescriptionEn,
      noindex: input.noindex,
      isActive: input.isActive,
    })
    .where(eq(pages.id, input.id));
  return { changed: true, slug: row.slug, diff };
}

export async function deletePage(tx: Tx, id: string): Promise<{ slug: string }> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`page:${id}`}, 0))`);
  const gone = await tx.delete(pages).where(eq(pages.id, id)).returning({ slug: pages.slug });
  const row = gone[0];
  if (row === undefined) throw new CmsPageNotFoundError();
  return row;
}

/** Is the target a product that is shown, or an active category? The same notion of "shown" the storefront uses. */
export async function targetIsLive(tx: Pick<Tx, 'execute'>, targetPath: string): Promise<boolean> {
  const [, kind, slug] = /^\/(product|category)\/(.+)$/.exec(targetPath) ?? [];
  if (kind === undefined || slug === undefined) return false;
  const result =
    kind === 'product'
      ? await tx.execute<{ ok: boolean }>(
          sql`SELECT true AS ok FROM products WHERE slug = ${slug} AND is_active AND published_at IS NOT NULL AND published_at <= now()`,
        )
      : await tx.execute<{ ok: boolean }>(
          sql`SELECT true AS ok FROM categories WHERE slug = ${slug} AND is_active`,
        );
  return result.rows.length > 0;
}

export async function createKeyword(tx: Tx, input: KeywordCreateInput): Promise<{ id: string }> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('link-keywords:write', 0))`);
  const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(linkKeywords);
  if ((count?.n ?? 0) >= MAX_LINK_KEYWORDS) throw new TooManyKeywordsError();
  if (!(await targetIsLive(tx, input.targetPath))) throw new KeywordTargetError();
  const inserted = await tx
    .insert(linkKeywords)
    .values({ locale: input.locale, keyword: input.keyword, targetPath: input.targetPath })
    .onConflictDoNothing()
    .returning({ id: linkKeywords.id });
  const row = inserted[0];
  if (row === undefined) throw new KeywordTakenError();
  return row;
}

export async function deleteKeyword(tx: Tx, id: string): Promise<void> {
  const gone = await tx
    .delete(linkKeywords)
    .where(eq(linkKeywords.id, id))
    .returning({ id: linkKeywords.id });
  if (gone.length === 0) throw new KeywordNotFoundError();
}
