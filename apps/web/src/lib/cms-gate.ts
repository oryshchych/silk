import { errorReason } from './error-reason';
import { createSlugSet } from './slug-set';

/**
 * The visible CMS pages as `locale:slug` keys. The proxy asks this before a page renders, so an unknown address, an inactive page or a page
 * with no text in this language gets the shared 404 and never a page cache entry. Same pattern as the blog gate: lazily loaded, refreshed
 * once a minute and on every admin change, stale-on-error; until the first load succeeds the request passes and the page decides.
 */
export const knownCmsPages = createSlugSet(
  async () => {
    const { listPageGateKeys } = await import('@store/core/cms');
    const { getDb } = await import('./db');
    return await listPageGateKeys(await getDb());
  },
  {
    onError: (error) => {
      process.stderr.write(
        `${JSON.stringify({ level: 'error', scope: 'cms-gate', reason: errorReason(error) })}\n`,
      );
    },
  },
);
