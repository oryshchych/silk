'use server';

import {
  cmsIdSchema,
  createKeyword,
  createPage,
  deleteKeyword,
  deletePage,
  keywordCreateSchema,
  pageCreateSchema,
  pageUpdateSchema,
  updatePage,
} from '@store/core/cms';
import { LINK_KEYWORDS_TAG, PAGES_TAG, pageTag } from '@store/shared/cache-tags';

import { adminAction } from '@/lib/admin/bound-action';
import { updateTags } from '@/lib/admin/invalidate';
import { knownCmsPages } from '@/lib/cms-gate';

/**
 * CMS pages and the automatic-link keywords. Every action names `pages.edit`, checked by `adminAction` BEFORE the input is parsed;
 * the audit row is written in the same transaction and never holds the text. Cached pages and the proxy's set of known addresses are
 * dropped only AFTER the commit. A keyword change expires the `link-keywords` read, which every page and blog post applies.
 */
function expirePage(slug: string): void {
  updateTags([PAGES_TAG, pageTag(slug)]);
  knownCmsPages.invalidate();
}

export async function createPageAction(input: unknown) {
  const result = await adminAction({
    permission: 'pages.edit',
    schema: pageCreateSchema,
    input,
    run: async ({ tx, input: parsed, audit }) => {
      const created = await createPage(tx, parsed);
      await audit({
        action: 'cms.page_created',
        entity: 'page',
        entityId: created.id,
        diff: { slug: created.slug, isActive: parsed.isActive },
      });
      return created;
    },
  });
  if (result.ok) expirePage(result.data.slug);
  return result;
}

export async function updatePageAction(input: unknown) {
  const result = await adminAction({
    permission: 'pages.edit',
    schema: pageUpdateSchema,
    input,
    run: async ({ tx, input: parsed, audit, skipAudit }) => {
      const done = await updatePage(tx, parsed);
      if (!done.changed) {
        skipAudit();
        return { id: parsed.id, slug: done.slug, changed: false };
      }
      await audit({
        action: 'cms.page_updated',
        entity: 'page',
        entityId: parsed.id,
        diff: done.diff,
      });
      return { id: parsed.id, slug: done.slug, changed: true };
    },
  });
  if (result.ok && result.data.changed) expirePage(result.data.slug);
  return result;
}

export async function deletePageAction(input: unknown) {
  const result = await adminAction({
    permission: 'pages.edit',
    schema: cmsIdSchema,
    input,
    run: async ({ tx, input: parsed, audit }) => {
      const gone = await deletePage(tx, parsed.id);
      await audit({
        action: 'cms.page_deleted',
        entity: 'page',
        entityId: parsed.id,
        diff: { slug: gone.slug },
      });
      return { id: parsed.id, slug: gone.slug };
    },
  });
  if (result.ok) expirePage(result.data.slug);
  return result;
}

export async function createKeywordAction(input: unknown) {
  const result = await adminAction({
    permission: 'pages.edit',
    schema: keywordCreateSchema,
    input,
    run: async ({ tx, input: parsed, audit }) => {
      const created = await createKeyword(tx, parsed);
      await audit({
        action: 'cms.keyword_created',
        entity: 'link_keyword',
        entityId: created.id,
        diff: { locale: parsed.locale, targetPath: parsed.targetPath },
      });
      return created;
    },
  });
  if (result.ok) updateTags([LINK_KEYWORDS_TAG]);
  return result;
}

export async function deleteKeywordAction(input: unknown) {
  const result = await adminAction({
    permission: 'pages.edit',
    schema: cmsIdSchema,
    input,
    run: async ({ tx, input: parsed, audit }) => {
      await deleteKeyword(tx, parsed.id);
      await audit({
        action: 'cms.keyword_deleted',
        entity: 'link_keyword',
        entityId: parsed.id,
        diff: {},
      });
      return { id: parsed.id };
    },
  });
  if (result.ok) updateTags([LINK_KEYWORDS_TAG]);
  return result;
}
