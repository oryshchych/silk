# Owner checklist

One page of what only you can do and decide. Checked against the code on 2026-12-20.
The full record, with every reason, is [`docs/plan/OWNER_QUEUE.md`](plan/OWNER_QUEUE.md); the ids in brackets point there.
Never paste a secret into chat or a PR. Put it in Dokploy or your local `.env`, then reply with the variable NAMES you set.

## Where things stand

1. Phases 0.5 to 11 are built and merged: catalog, cart and checkout, payments, admin, orders, SEO, accounts, legal drafts, content tools, reports, marketing and blog. Phase 12 (hardening and launch) has not started.
2. Staging runs at https://staging.damazla.com (Dokploy project `store`, Hetzner VPS), closed by basic auth and `noindex`, redeployed after every merge. The daily database backup to R2 runs (you checked it on 2026-11-27).
3. The worker (background jobs) is not built for deployment yet. So no e-mail leaves the system, no cart reminder, no automatic cancel or payment check, no "bought together" row, no alerts.
4. There is no Resend, media bucket, Sentry, Telegram bot, or payment, fiscal or Nova Poshta sandbox yet. Those parts are tested only against local fakes.
5. Production does not exist yet. The shop name on the site is still the placeholder `LACE & SILK`, not Damazla.

## Staging and production

One code base (`main`), two separate copies of the shop on the same server.

| | Staging (test shop) | Production (real shop) |
|---|---|---|
| Address | https://staging.damazla.com, behind a password, hidden from Google | https://damazla.com (not created yet) |
| Dokploy project | `store` | a separate project, to be created |
| Updates | by itself after every merge into `main` | only when you press Deploy, after checking on staging |
| Database | its own, test data | its own, real orders, daily backups |
| Payments, Nova Poshta | test keys: no money, no real waybills | live keys |
| E-mail | every mail goes to your test inbox (`EMAIL_TO_OVERRIDE`) | real customers |
| `APP_ENV` | `staging` | `production` |

The difference is only the environment variables in Dokploy. `APP_ENV=staging` makes the shop turn on the password, hide from Google, redirect mail and switch analytics off. So there is no `stage` branch. A change reaches customers like this: a PR is merged, staging updates itself, it is checked there, then you press Deploy on production. In phase 12 CI will build the shop once and production will run exactly the build that passed staging. [Q98]

Production always runs a fixed version (a tag such as `v2026.12.20`), never "whatever is in `main` now". So a big unfinished change in `main` never blocks an urgent fix: the fix is made on top of the version in production, checked on staging, released as a new version, and also merged into `main`. Big changes that are not ready are merged switched off (feature flag). Set up in phase 12. [Q98, option A]

Each environment has its OWN `AUTH_SECRET`. It encrypts the admins' TOTP keys in that database: restore the database without the same value and no admin can sign in. Keep a copy of each in the password manager (staging: useful; production: required).

## Do now

Ordered by what it unblocks.

- [ ] Generate `AUTH_SECRET` (`openssl rand -base64 48`) and save it in the password manager. Set it in Dokploy, project `store`, staging environment. Tell me: "AUTH_SECRET set". [Q40]
- [ ] Create the first owner account: over SSH on the server, follow `docs/DEVELOPMENT.md`, "Admin accounts". Then sign in at `/admin/login`, set up TOTP and save the 10 recovery codes. Tell me: "owner created". [Q40]
- [ ] Media bucket (Cloudflare R2): create the bucket, a public media domain and an API token for that bucket only. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_MEDIA`, `MEDIA_PUBLIC_BASE_URL` in Dokploy (staging). Upload one photo in the admin and open its URL. Tell me: the names set. [Q45]
- [ ] On that media domain add a Cloudflare transform rule `X-Content-Type-Options: nosniff` and turn public listing off. You must do this before the first legal PDF is published. [Q76]
- [ ] Start the content: forty products in uk and en, photos with alt text, a text for every category (`docs/CONTENT_GUIDE.md`). Where: the staging admin. Tell me: nothing until it is ready. [Q81]
- [ ] Send the size charts of the brands you resell, when the suppliers give them. Tell me: the files. [Q19]

### Accounts to open (can run in parallel)

| Service | What to create | Where the values go | Variable names |
|---|---|---|---|
| Resend [Q31, Q33] | account, domain `damazla.com` verified (add the DNS records Resend shows in Cloudflare), an API key | Dokploy, staging | `RESEND_API_KEY`, `EMAIL_FROM` (an address on the verified domain). `EMAIL_TO_OVERRIDE` stays set on staging |
| Telegram [Q15] | a bot (BotFather) and the chat for alerts | password manager for now | none yet: the worker PR names them |
| Sentry [phase 12] | one project for staging, one for production | Dokploy, later | `SENTRY_DSN` (nothing reads it until phase 12 wires Sentry) |
| R2 media [Q45] | the bucket from "Do now" | Dokploy, staging | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_MEDIA`, `MEDIA_PUBLIC_BASE_URL` |
| Mono [Q13] | acquiring test (sandbox) token | your local `.env` (sandbox values; live ones only in production later) | `MONO_PLATA_TOKEN` |
| WayForPay [Q32] | merchant account for the sandbox run | your local `.env` | `WAYFORPAY_MERCHANT_ACCOUNT`, `WAYFORPAY_SECRET_KEY` |
| Checkbox [Q3] | account with a test cash register | password manager for now | none yet: it needs a licence key, a cashier login and password; names come with the worker PR |
| Nova Poshta [Q2, Q49] | API 2.0 key (sandbox or a read-only test), and the shop's sender refs | your local `.env` | `NOVA_POSHTA_API_KEY`; the sender refs go into `settings.np_sender` (Q97) |

Nothing from Resend is sent until the worker runs. Once the worker PR is merged, a session asks you to send one verification and one password-reset mail to a test inbox and to check them in dark mode. [Q63, Q33]

## Do before launch

- [ ] Make the content gate pass on staging: `pnpm content:check --gate --allow-remote` must print `GATE: PASS`. A session will write the steps to reach the staging database from your machine (its port is not published). [Q81]
- [ ] Send your company data (legal name, EDRPOU, registered address, phone, e-mail), the real delivery tariff, the free-shipping threshold and the bank-transfer details. These are not secrets, so you can send them in chat. [Q77, Q26, Q97]
- [ ] Set the customer thresholds you want (VIP from 10 000 UAH, "lapsed" after 180 days are placeholders). [Q48]
- [ ] Production Dokploy environment: `TRUSTED_PROXY_HOPS=2`. In Traefik (Dokploy), trust forwarded headers from the Cloudflare IP ranges only. In the Hetzner firewall, allow web traffic from Cloudflare only. [Q24]
- [ ] Cloudflare: rate-limit rules for search and the checkout routes. [Q21, Q25, Q29]
- [ ] Production Dokploy environment: `GA4_MEASUREMENT_ID`, `GTM_CONTAINER_ID`, `META_PIXEL_ID`. In GTM, set up the consent checks. [Q62, Q60]
- [ ] With the public URL: add `/feed/google.xml` in Merchant Center and `/feed/facebook.csv` in Meta Commerce Manager. Run the Rich Results Test on one product and add the sitemap in Search Console. [Q62]
- [ ] In a real browser on production: the cookie banner shows, nothing loads before Accept, and a refusal clears the cookies. [Q62]
- [ ] Hetzner console: take a VPS snapshot before launch (phase 12 then tests the rollback). Tell me: the snapshot name.
- [ ] Live payment, fiscal and Nova Poshta keys go into the production environment only, after the sandbox runs pass. [Q13, Q32, Q3, Q49]

## Needs a lawyer (or the accountant)

- [ ] Replace each draft legal text with the lawyer's version (terms, privacy, delivery and payment, returns, about, FAQ, contacts, uk and en). Publish each as a new version in the admin; this removes the "Draft: needs a lawyer" banner. [Q77, Q80]
- [ ] Decide whether checkout must be blocked while no terms or privacy text is published. Today an order is accepted and records `v0-placeholder`. [Q80]
- [ ] Returns: may homewear (pyjamas, robes, lounge) be returned for any reason, and in what window? Underwear and hosiery: defect, wrong item and not-as-described only. [Q75, Q79, Q71]
- [ ] Privacy text must cover: the anonymous view counter (a daily hash, kept 90 days), cookie consent and the named third parties (Google, Meta), account data, how to delete or export your data. [Q88, Q60, Q64, Q66]
- [ ] Review terms and moderation rules. Newsletter and cart-reminder consent wording. Where the accepted terms version is stored. [Q73, Q91, Q89, Q78]
- [ ] Accountant: the return fiscal receipt when a refund exceeds the sale, and the COD paper receipt in the parcel. [Q37, Q4]

## Questions for you

If you say nothing, the default applies.

1. **Password reset for admins [Q96].** Default: add an audited `reset-password` command in phase 12. Why: today a lost owner password has no way back.
2. **Settings screen [Q97].** Default: a small owner-only settings screen (company, contacts, tariff, Nova Poshta sender), as a PR beside phase 12. Why: otherwise each change is SQL on the production server.
3. **Worker first in phase 12 [Q31].** Default: yes, the worker with Resend and the Telegram alert goes first. Why: it unblocks every e-mail, the alerts, the payment checks and the cart reminders.
4. **Branding PR [Q1].** Default: build it now as its own PR (name Damazla, `#ffc8dd`, Cormorant Garamond + Inter). Why: you decided it on 2026-11-27, but nothing was built yet.
5. **Re-confirm: cash on delivery in reports [Q85].** Default: COD orders count as zero revenue until a carrier payout is recorded (the report lists them separately). Worth re-confirming because COD may be most of your sales; the alternative is a "record payout" feature.

## Already decided, no action

- Q1: name Damazla, palette around `#ffc8dd`, no third-party brand anywhere.
- Q2, Q3, Q13, Q32: build against fakes; one sandbox run each once the accounts exist.
- Q8: daily backup verified by you on 2026-11-27. WAL archiving and a restore test are phase 12.
- Q9: `main` is protected. Q11: the merge gate stays a guard rail.
- Q19: standard size table and our own measuring instructions ship now.
- Q24, Q25, Q29: rate limits at Cloudflare, plus the in-app limits as a safety net.
- Q26: placeholder tariffs (NP 70, courier 120, Ukrposhta 55, free from 2000 UAH) until you send the real ones.
- Q31: one worker PR, with the outbox watcher (Q15) and payment checks (Q27).
- Q40: `AUTH_SECRET` lives in the password manager and Dokploy only.
- Q43, Q55: admin sign-in, lockout and session hardening in phase 12; no forced password change yet.
- Q45, Q47: you upload the first test photo yourself; a weekly job will remove orphan photos.
- Q54: the old "pending to shipped" shortcut is removed in phase 12.
- Q67: account lockout risk accepted until phase 12 throttling.
- Q75, Q79: returns only for defect, wrong item or not as described, until the lawyer says otherwise.
- Q83, Q84: the content gate is a manual pre-launch step, not CI.
- Q86: shipping fees are not margin revenue.
- Q87: reports are plain SQL (fast enough), no materialised views.
- Q89, Q90, Q91: cart reminder only for consenting signed-in customers; one-click unsubscribe headers come with the worker.
- Q92 and the migration snapshots: no longer needed (staging already has 0024 to 0031; production starts empty).
- Q94: blog without pictures for now.
- Q98: no `stage` branch: staging and production run the same `main`; production deploys by hand (auto-deploy off), one image for both in phase 12. Option A (2026-12-20): production runs a tagged release; hotfixes branch from that tag (you chose this over separate `stage` and `main` branches).
- Q95: the duplicate memory limit was removed; upgrading Docker on the server is safe again.

## Caveats

- **`scripts/admin-user.ts create` cannot reset a password.** It refuses an address that already exists, whatever `docs/SECURITY.md` says. Keep the owner password and the 10 recovery codes in the password manager. [Q96]
- The production compose still reads `env_file: [.env.backup]` for the WAL backup, and Dokploy creates only `.env`. Phase 12 must fix this before production starts.
