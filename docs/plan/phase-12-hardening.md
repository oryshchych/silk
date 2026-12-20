## Фаза 12 — Загартовування й запуск (1–1.5 тижня)

**Не скорочувати.**

- Аудит доступів: пройти `SECURITY.md` прямими запитами в обхід UI.
- Rate limiting, Turnstile, honeypot.
- Sanitization rich-text перед збереженням і при рендері.
- Sentry, структуровані логи, алерти в Telegram на 5xx і невдалі вебхуки.
- Навантаження: 100 rps на PLP, 20 rps на checkout.
- A11y: keyboard-навігація, aria-label, контраст ≥ 4.5:1, alt всюди.
- **Архівування WAL** (pgBackRest або WAL-G) у R2 + щоденний повний бекап.
  Щоденного `pg_dump` недостатньо: RPO до 24 годин для магазину з платежами
  неприйнятний.
- **Відновлення на чистий інстанс, зокрема point-in-time** на момент 30 хвилин
  тому. Бекап, який не розвертали, не існує.
- **One image for staging and production (Q98, ADR-10):** CI builds the image once, pushes it to GHCR, both Dokploy projects run it by digest; `NEXT_PUBLIC_SITE_URL` stops being a build argument (or the plan says why two images are acceptable). Until then production deploys by hand with auto-deploy off.
- **Production runs a pinned release, not the head of `main` (Q98, option A):** a release is a git tag `vYYYY.MM.DD[.N]` on a commit whose image passed staging; production is deployed by that tag's image digest. Hotfix: only when one is needed, a branch `release/<tag>` is created from the tag in production; the fix (no schema changes) is a PR into that branch with CI and review, its image is checked on staging, a new tag is cut on it and deployed; the same fix goes into `main` by a normal PR. Unfinished large work merged into `main` sits behind a feature flag that is off. The procedure goes into `RUNBOOK.md`; CI and the merge gate must accept PRs into `release/*` (guard-rail change, merged by the owner).
- `RUNBOOK.md`: впала платіжка, впав NP API, кінчилось місце, потік 5xx, треба відкатитись.
- Cron: кеш НП, покинуті кошики, авто-скасування, звільнення резервацій, звірка `reserved_quantity`, матвʼюшки, фіди, бекап, очистка `product_views`.

**Критерії приймання:**
- [ ] Анонімний запит до будь-якої адмінської мутації → 401/403
- [ ] `cost_price` і `audit_log` недосяжні жодним публічним маршрутом
- [ ] Бекап відновлено на чисту БД, магазин піднявся
- [ ] Point-in-time recovery на момент 30 хвилин тому виконано успішно
- [ ] `proxy.ts` не робить запитів до Postgres під навантаженням
      (перевірити `pg_stat_statements` під 100 rps, ADR-14)
- [ ] 100 rps на PLP: p95 < 300 мс, нуль 5xx
- [ ] Snapshot VPS зроблено, rollback перевірено
- [ ] Hotfix drill: production on tag A, a newer unreleased commit on `main`; a hotfix from tag A reaches production without that commit, and the fix is also on `main`
- [ ] Staging усе ще закритий від індексації

---
