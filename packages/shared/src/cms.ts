/**
 * CMS pages (about the shop that are not legal texts): public addresses and shapes shared by the admin, the storefront, the proxy
 * gate and the sitemap. A page lives at `/info/<slug>`; the slug is a lower-case word with hyphens (the database refuses anything else).
 */
import { BLOG_SLUG, BLOG_SLUG_MAX } from './blog';

export const INFO_PATH = '/info';
export const infoPagePath = (slug: string): string => `${INFO_PATH}/${slug}`;
export const isInfoSlug = (value: string): boolean =>
  value.length <= BLOG_SLUG_MAX && BLOG_SLUG.test(value);

/** Automatic links: at most this many per page, and this many keywords in the table. */
export const AUTO_LINK_MAX_PER_PAGE = 3;
export const MAX_LINK_KEYWORDS = 200;

/** The characters a keyword may hold (the same set as the database CHECK `link_keywords_keyword`). */
export const KEYWORD_PATTERN = /^[A-Za-z0-9Ѐ-ӿ][A-Za-z0-9Ѐ-ӿ '’-]{0,58}[A-Za-z0-9Ѐ-ӿ]$/;
/** A target is a product or a category of this shop, nothing else (the same rule as `link_keywords_target`). */
export const LINK_TARGET_PATTERN = /^\/(product|category)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
