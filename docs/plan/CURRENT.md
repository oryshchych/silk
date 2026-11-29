# CURRENT.md: working state

> Memory between sessions: state lives here and in git. Updated as the last action of every session.

## Current phase
**Phase 11, "marketing and blog": DONE (slices A to F, all merged).** Phase 12 starts in a NEW session on the standing go-ahead
(`docs/AUTONOMOUS_MODE.md`). English technical text; one phase per session.
Elapsed: day 1 (2026-11-27) about 6 h, slices A to E1 (first PR 09:07 UTC, last merge 14:49 UTC); day 2 (2026-11-29) about 6 h,
E2 and F (first PR 11:40 UTC, last merge 17:30 UTC). Longest wait: #117, about 5 h opening to merge (one review round, two smoke-web failures).

| PR | Slice | Fix rounds |
|---|---|---|
| #110 | A: promo codes admin tab (`/admin/marketing/promo-codes`) | 1 (5 should-fix) |
| #111 | B: abandoned cart, ONE reminder through the outbox | 1 (5 should-fix) |
| #112 | C: newsletter double opt-in (migration 0024) | 1 (2 blockers on consent, 6 should-fix) |
| #113 | D: home banners, desktop and mobile pictures (migrations 0025 to 0027) | 2 (5 should-fix, then restore of reformatted files) |
| #114 | E1: blog, tags, indexable posts, `Article` JSON-LD (migrations 0028, 0029) | 1 (8 should-fix) + 5 smoke-only fixes |
| #116 | E2: CMS pages `/info/[slug]` and automatic internal links (migration 0030) | 1 (3 should-fix: quadratic keyword scan, link lifetime, page description) |
| #117 | F: bought together, nightly `product_pairs` job (migration 0031) | 1 (4 should-fix) + 2 smoke-web fixes |

## Acceptance criteria (all executed)
- [x] Abandoned-cart mail once, not after an order: `apps/worker/test/cart-reminder-delivered.int` and `packages/core/test/marketing-carts.int`
- [x] Promo statistics equal `consumed` redemptions: `promo-admin.int` (a mutation reading `uses_count` fails it)
- [x] Two parallel last uses, one passes: `create-order.int` and `promo-admin.int` "an edit and a checkout cannot interleave"
- [x] Two cancel paths at once free the use once: `promo-admin.int`
- [x] Same answer for a missing and an exhausted code: `promo-admin.int`, `checkout.int`, `apps/web/test/checkout-promo-limit.int`
- [x] Blog post indexable with `Article` JSON-LD: `blog.int`, `buildArticle` unit tests, blog checks in `scripts/smoke-admin.ts` (CI `smoke-web`)
- [x] CMS page and auto-links: `cms` int tests, `applyAutoLinks` unit tests (3 links at most, none in links, headings or quotes), smoke checks of `/info/[slug]`
- [x] Bought together: `packages/core/test/pairs.int` (14 tests, literal numbers, 12 mutations caught: threshold 5 vs 4, DISTINCT, 365-day
  window, cap 30, ties, timeout, lock; rollback; reader never sees an empty table; two runs on separate connections) and the smoke-web check

## Owner side (all in `docs/plan/OWNER_QUEUE.md`)
- **Q92** BEFORE migration 0024 is deployed anywhere: `SELECT lower(email), count(*) FROM newsletter_subscribers GROUP BY 1 HAVING count(*) > 1`
  and resolve pairs by hand (the dedupe keeps the oldest row whole)
- **Q31** worker and Resend (`RESEND_API_KEY`, `EMAIL_FROM`, the worker service): until deployed the cart reminder and the newsletter
  confirmation mail are queued, never sent, and `products.refresh-pairs` never runs (no "bought together" row appears). In production the
  pairs job needs its own pool and the 3 min statement timeout it sets, never the web pool (`docs/MARKETING.md`).
  **Q90** `List-Unsubscribe` headers, built with Q31. **Q89** guests are not reminded. **Q91** the newsletter consent does not cover cart
  reminders. **Q93** banner drafts, files and the 0025/0026 snapshots. **Q94** no blog pictures
- Snapshot `banners`, `blog_posts`, `pages`, `link_keywords` and `product_pairs` before applying 0025 to 0031 (forward-only)
- Staging has no worker: `carts.remind-abandoned` and `products.refresh-pairs` do not run there

## Lifetimes to know
- Product page (ISR `revalidate = 3600`) over a 15-minute pairs cache: a new pairs row or a hidden partner shows up after up to about 1 h 15 min
- A CMS or blog link target change shows after up to about 10 minutes. The unused index `product_pairs_rank_idx` stays (0031 is committed)

## Not built or not verified
- No real browser pass (banner layout shift, LCP), no Rich Results Test, no real Resend or R2 run; limiters are per process
- No blog pictures or feed, no campaign sending or subscribers screen, no promo product picker
- Flaky under load, pass alone: `webhook.int`, `auth.int` timing, `catalog-admin.int`, "too many clients" in `locks.int` and `reports-all.int`

## Deviations from the plan
- Earlier E split (owner stopped the phase on 2026-11-27) was reversed: E2, auto-linking and F were built on 2026-11-29 in two PRs
- Eight migrations (0024 to 0031) where the plan had none: consent, banner, blog, CMS and pairs rules
- Process failures (author): `prettier --write` over `packages/db` reformatted 27 committed snapshots (restored); my first PASS comments
  on #110 and #111 missed what specialists found; #112 had two consent blockers; worker "dead letter empty" checks proved nothing until #112;
  smoke checks failed six times on #114 for test mistakes. On #117 my reviews did not notice `smoke-web` was red, and the smoke failed twice
  for test setup: first a product inserted by SQL was unknown to the proxy's slug set, then the real cause, an insert without
  `is_active` (it defaults to false), so the 404 was correct. Only a run against the built server found it; I had guessed the first cause
