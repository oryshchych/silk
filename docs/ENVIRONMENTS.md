# ENVIRONMENTS.md

Три середовища: `local`, `staging`, `production`. Обґрунтування — ADR-13.

---

## Матриця

| | local | staging | production |
|---|---|---|---|
| БД | Docker, `pnpm db:seed` | Docker, **анонімізований** дамп прода | Docker, volume + `pg_dump` → R2 |
| Mono / WayForPay | тестові дані + тунель | тестові дані | live |
| Нова Пошта | тестовий ключ | тестовий ключ | live |
| Укрпошта | sandbox | sandbox | live |
| Email | Mailpit у compose, нікуди не виходить | Resend + `EMAIL_TO_OVERRIDE` | реальні відправки |
| Індексація | — | basic auth + `X-Robots-Tag` + `robots.txt` Disallow | відкрито |
| Аналітика | вимкнена | вимкнена | GA4 / Pixel |
| Sentry | вимкнений | окремий проєкт | окремий проєкт |
| `APP_ENV` (серверна!) | `local` | `staging` | `production` |
| Postgres | дефолт | `shared_buffers=128MB` | `shared_buffers=512MB` |

Staging і production живуть на тому ж VPS як окремі compose-проєкти з окремими
volume. Основне обмеження — RAM, тому staging урізаний.

---

## Локальні вебхуки

Платіжки не можуть стукати на `localhost`. Тунель:

```bash
# NAMED tunnel зі сталим DNS hostname:
cloudflared tunnel create store-dev
cloudflared tunnel route dns store-dev dev.example.com
cloudflared tunnel run store-dev
```

**Виправлення попередньої версії:** там стояло `cloudflared tunnel --url ...`
з твердженням «без ротації домену». Це неправда — така команда створює Quick
Tunnel із **випадковим** піддоменом, який змінюється на кожен запуск. Наслідок
неприємний: провайдер продовжує стукати на стару адресу, а ви шукаєте
проблему в перевірці підпису або в обробнику.

Той самий payload для повторної відправки зберігайте у
`packages/payments/__fixtures__/` — це ж і фікстури для тестів
ідемпотентності.

---

## Три пастки

### 0. Basic auth блокує callback провайдерів

Найшвидша пастка: браузерний checkout після введення пароля працює, а
провайдер отримує `401` від reverse proxy і навіть не доходить до перевірки
підпису. Запланований end-to-end платіж на staging не проходить, і причина
неочевидна.

З basic auth і будь-яких браузерних challenge виключаються **точні
POST-маршрути** вебхуків — не префікс `/api`, не весь `/api/webhooks`.
На них лишається перевірка підпису, обмеження розміру тіла й журналювання.
Ці маршрути також не проходять через locale- і canonical-редіректи.

Обов'язково: зовнішній тест callback **без** basic auth credentials.

### 1. Staging потрапляє в індекс

Найдорожча помилка. Ви отримуєте повний дубль каталогу на другому домені, і
Google сам вирішує, який вважати основним.

Захист **тришаровий**, одного шару недостатньо:

1. Basic auth — у застосунку (`apps/web/src/proxy.ts` +
   `src/lib/staging-gate.ts`), не на рівні Caddy / Dokploy: так виключення
   точних POST-маршрутів вебхуків (`STAGING_BASIC_AUTH_EXCLUDE`) і
   `/api/health` покриті тестами й однакові на будь-якому хостингу
2. `X-Robots-Tag: noindex, nofollow` у відповіді — на всьому поза production
3. `robots.txt` з `Disallow: /` — `APP_ENV` читається під час запиту, тож той
   самий образ у production віддає `Allow`

`robots.txt` окремо не рятує — він забороняє обхід, а не індексацію. URL, на
який є зовнішнє посилання, може потрапити в індекс без обходу.

Перевірка входить у критерії приймання фази 0 **і** фази 12.

### 2. Реальні листи зі staging

Ви розвернули дамп, запустили воркер покинутих кошиків — і кілька сотень людей
отримали лист від тестового стенду.

`EMAIL_TO_OVERRIDE` перекриває **всіх** отримувачів на staging. Це перевіряється
кодом, а не пам'яттю: якщо `APP_ENV !== 'production'` і `EMAIL_TO_OVERRIDE`
не заданий — застосунок падає на старті, а не тихо розсилає.

Перевірка опирається на серверний `APP_ENV`, **не** на `NEXT_PUBLIC_ENV`:
останній вшивається під час build, тому один образ на двох середовищах вважав
би себе production і обійшов захист (ADR-10).

### 3. Персональні дані в дампі — allowlist, не denylist

Попередня версія перелічувала колонки для затирання. Такий підхід **не
працює**: перелік завжди неповний. Він пропускав `orders.comment`,
`orders.admin_note`, `orders.ip`, `orders.user_agent`, `orders.ttn`,
`payment_events.raw_payload` (де телефон і адреса лежать у JSON провайдера),
коментарі та **фотографії** в запитах на повернення, `audit_log.diff` зі
старими значеннями, і відкладені задачі pg-boss із реальними отримувачами.

Тому інверсія: **дозволено лише те, що явно перелічено.**

- Вільний текст, зовнішні payload і вкладені JSON — замінити синтетикою або очистити.
- `auth_*`, `checkout_intents`, `orders.access_token_hash` — видалити повністю.
- Черга pg-boss — очистити: production-задачі на staging не мають виконуватись.
- Фото повернень і відгуків — не переносити.

Санітизована копія створюється в **ізольованому процесі до** того, як staging
отримує доступ. Результат перевіряється контрольними маркерами (шукати
реальні номери телефонів, email-патерни, назви міст) **по всіх таблицях і
всередині JSON**, а не лише по очевидних контактних колонках.

Скрипт — `infra/anonymize.sql`, застосовується **до** імпорту.

---

## Промоушен staging → production

Порядок має значення. Міграції перед деплоєм коду, якщо вони адитивні;
після — якщо руйнівні (тоді потрібен двофазний реліз).

- [ ] CI зелений: typecheck, lint, unit, e2e
- [ ] `drizzle-kit check` без дрейфу
- [ ] Міграції прогнані на staging з дампом прода — не на seed-даних
- [ ] Міграції перевірені на час виконання: `ALTER TABLE` на великій таблиці блокує
- [ ] Тестовий платіж end-to-end на staging пройшов
- [ ] Тестова ТТН створилась (на тестовому ключі НП)
- [ ] `grep` по `.next/static` не знаходить секретів
- [ ] Snapshot VPS зроблено
- [ ] `pg_dump` виконано вручну перед релізом, файл перевірено
- [ ] Rollback-процедура з `RUNBOOK.md` під рукою
- [ ] Реліз не в п'ятницю ввечері

Releases and hotfixes (Q98, option A; set up in phase 12): production runs a
tagged release (`vYYYY.MM.DD[.N]`) by image digest, never the head of `main`.
A hotfix goes into a `release/<tag>` branch cut from the tag in production,
carries no schema change, is checked on staging, tagged and deployed, and is
also merged into `main`. Unfinished work in `main` stays behind a feature flag
that is off, so `main` can be released at any time.

Після деплою:

- [ ] `/api/health` відповідає
- [ ] Реальний платіж на 1 ₴ і повернення пройшли
- [ ] `curl -A Googlebot` на PDP віддає метадані
- [ ] Sentry не сипле новими помилками 15 хвилин
- [ ] Воркер підхопив cron (перевірити таблицю pg-boss)

---

## Змінні, специфічні для середовища

Решта — у `.env.example`.

```bash
APP_ENV=staging                  # СЕРВЕРНА, без NEXT_PUBLIC_ (ADR-10)
EMAIL_TO_OVERRIDE=you@mail.com   # обов'язково коли APP_ENV != production
STAGING_BASIC_AUTH_USER=
STAGING_BASIC_AUTH_PASSWORD=
STAGING_BASIC_AUTH_EXCLUDE=/api/webhooks/mono,/api/webhooks/wayforpay
```

Пам'ятайте ADR-10: один Docker-образ їде на staging і production, тому значення,
що мусять читатись у рантаймі, читаються після `await connection()` — і **лише
серверні**, без `NEXT_PUBLIC_`. Інакше staging піде платити live-токеном.

Промоушен перевіряється запуском **того самого image digest** із двома
наборами env, а не двома незалежними білдами.

### Web runtime notes

- `SITE_URL` is the runtime public origin (canonical, hreflang). It is required on staging and in production; compose fills it from the project's `NEXT_PUBLIC_SITE_URL` when it is not set, so the value is per environment and never baked into the image.
- Never set `HOSTNAME` (or `next start -H`) to a specific IP or host name for the app: bound to `127.0.0.1` the proxy re-runs on next-intl's internal rewrite and the unprefixed Ukrainian pages loop. The Dockerfile sets `HOSTNAME=0.0.0.0`; leave it.
- `pnpm smoke:web` (after `pnpm --filter web build`, with the local dev database migrated and seeded, or `--database-url=...`) checks a real server: locale routing, the `/uk` redirect, real 404 pages, canonical/hreflang/JSON-LD in the primary HTML, the ISR cache and that `SITE_URL` is read at runtime.
- `TRUSTED_PROXY_HOPS` is the number of reverse proxies in front of the app that append to `X-Forwarded-For` and are trusted (default 1: Traefik; 2 behind Cloudflare). The rate limit keys on the entry that many places from the right; it must match the real topology or the limit keys on an address the client chose.
- Analytics (phase 6): `GA4_MEASUREMENT_ID`, `GTM_CONTAINER_ID` and `META_PIXEL_ID` are optional public identifiers (not secrets), read at runtime and used ONLY when `APP_ENV=production` (staging and local never carry a tracker). Nothing is requested from Google or Meta until the visitor accepts the matching category in the cookie banner (Consent Mode v2 starts denied); with a GTM container the GA4 id is not loaded separately. The decision is the cookie `silk_consent` (six months). A malformed identifier does not stop the server: it is ignored and its NAME is logged once (`scope: analytics`). Pages are cached (ISR) with the identifiers they were rendered with, so a changed identifier reaches a cached page at its next revalidation or a restart.
- Payments (phase 3): `MONO_PLATA_TOKEN`, `WAYFORPAY_MERCHANT_ACCOUNT` and `WAYFORPAY_SECRET_KEY` are server-only secrets; a provider without its credentials is absent from checkout and its webhook route answers 503. `MONO_API_BASE_URL`, `WAYFORPAY_API_BASE_URL` and `WAYFORPAY_MERCHANT_DOMAIN` are optional (sandbox or fake endpoints; the shop domain registered with WayForPay, default the host of `SITE_URL`); the adapters refuse plain http outside loopback. `PAYMENT_PAGE_HOSTS` adds hosts accepted as payment pages (comma separated, a sandbox or a fake): a buyer is only ever redirected to https on the provider's own domain (monobank.ua, wayforpay.com) or one of those hosts. The callback routes are `POST /api/webhooks/mono` and `POST /api/webhooks/wayforpay`: exact paths, the only ones excluded from the staging basic auth. They are rate limited per client for every method (600 a minute), capped at 16 KiB, and a refused message is quarantined: at most 300 refused bodies are stored a minute over all clients and at most 5000 rows are kept (a genuine callback never depends on either limit). The age-based cleanup (14 days) is the worker job `quarantine.cleanup`; it runs once the worker is deployed (Q31), and until then the 5000-row cap is the only bound.
- Request bodies: Next buffers every request body in memory for `proxy.ts` (default 10 MB per request). `experimental.proxyClientMaxBodySize` is set to 64 KB in `next.config.ts` (no route takes more than a checkout form), and the web service has `mem_limit: 1g` in `docker-compose.yml`, so a flood restarts the container instead of exhausting the host.
- Reconciliation is wired in `apps/worker` (`payments.reconcile-open`, every ten minutes) and the expiry job is scheduled by default since it exists (Q27); both run only once the worker is deployed (Q31).
- `pnpm smoke:web` also runs the payment flow against local fakes of both providers (the app is started with the fake endpoints and test keys, never real ones): redirect to the provider, `paid` only from a verified callback, garbage first then the genuine message, five identical callbacks, "another card" as a second attempt on the same order, route guards, and no secret in `.next/static`.
