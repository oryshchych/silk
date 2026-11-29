/**
 * Cached public reads of the CMS pages and the automatic-link keywords (ADR-8). A key is a locale plus a slug the proxy gate already
 * checked, nothing else a client can choose. Tags: `pages` and `pages:{slug}` for a page, `link-keywords` for the table (a keyword
 * change expires every page and post that applied it, because they read the table through this cache).
 */
import { unstable_cache } from 'next/cache';

import { getPublishedPage, listActiveKeywords } from '@store/core/cms';
import { descriptionFromHtml } from '@store/shared/blog';
import { LINK_KEYWORDS_TAG, PAGES_TAG, pageTag } from '@store/shared/cache-tags';
import type { SiteLocale } from '@store/shared/seo';

import { getDb } from './db';

const TTL = 5 * 60;

export const getCachedPage = (slug: string, locale: SiteLocale) =>
  unstable_cache(
    async () => await getPublishedPage(await getDb(), slug, locale),
    ['cms-page', slug, locale],
    { tags: [pageTag(slug), PAGES_TAG], revalidate: TTL },
  )();

export const getCachedKeywords = (locale: SiteLocale) =>
  unstable_cache(
    async () => await listActiveKeywords(await getDb(), locale),
    ['link-keywords', locale],
    {
      tags: [LINK_KEYWORDS_TAG],
      revalidate: TTL,
    },
  )();

/** The search description: the one the editor wrote, else the first paragraph of the page (a page never goes out with none). */
export const pageDescription = (page: {
  metaDescription: string | null;
  bodyHtml: string;
}): string | null => page.metaDescription ?? descriptionFromHtml(page.bodyHtml);
