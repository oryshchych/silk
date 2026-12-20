# DEVELOPMENT.md

Девелоперський сетап. Усе з цього файлу входить у **фазу 0** — до першого
рядка доменного коду, не після.

Принцип: правило, яке не перевіряється автоматично, не існує. У `CLAUDE.md`
було написано «ніяких `any`», але жодне правило цього не забороняло — тобто
це було побажання, а не інваріант.

---

## 0. Версії — перевірено на вересень 2026

Перша редакція цього файлу містила застарілі версії з пам'яті (Node 22,
TS 5.x, PG 16). Виправлено.

| Компонент | Версія | Примітка |
|---|---|---|
| **Node.js** | **24 LTS** | Active LTS. 22 перейшов у Maintenance, 26 — Current (травень 2026) і для продакшену ще не бажаний. Пін через `.nvmrc` + `engines` + `engine-strict=true` |
| **TypeScript** | **6.0** | Не 7. Обґрунтування нижче |
| **PostgreSQL** | **18** | 18.6 стабільна, 19 у beta. Було 16 — два мажори тому |
| Next.js | 16.4 | |
| React | 19.2 | |
| pnpm | 10+ | postinstall-скрипти блоковані за замовчуванням |

### Чому TS 6, а не 7

TypeScript 7.0 вийшов у липні 2026 — нативний компілятор на Go, збірка у
8–12 разів швидша. Спокусливо, але для цього проєкту передчасно, і причина
конкретна: **у 7.0 немає стабільного програмного API** (обіцяють у 7.1).
Тому TS 7 не можуть використовувати typescript-eslint, Drizzle-парсер і
тулінг Vue, Svelte, Astro, MDX, Angular.

Наш енфорсмент «ніяких `any`» цілком тримається на type-aware лінтингу.
Поставити лише TS 7 — це не «лінт впаде», це **лінт замовкне**: ESLint не
видасть помилки, просто перестане застосовувати `no-unsafe-*`. Ви дізнаєтесь
про це через місяць, коли `any` вже розповзся.

Технічно можна поставити обидва під аліасами (`@typescript/native` для
`tsc`, `@typescript/typescript6` для API) — так робить Nx. Але це складність
зараз в обмін на секунди збірки, яких на магазині ви не помітите. `tsc` тут
не вузьке місце.

**Мігруєте на 7 після 7.1 зі стабільним API** — тоді це буде зміна однієї
версії, а не конструкція з аліасів.

### Дефолти, які варто знати заздалегідь

TS 7 приймає дефолти 6.0 і робить їх порушення хардовими помилками. Оскільки
ми на 6.0, це ще налаштування, а не примус — але вписуємо одразу так, щоб
майбутній перехід був безболісним:

- `strict: true` — у 6.0 вказуємо явно, у 7 стане дефолтом
- `types: []` — у 7 дефолт, тому глобальні типи перелічуємо явно **вже
  зараз** (`"types": ["node"]`). Інакше при апгрейді «раптово зникнуть
  типи Node», і це найчастіша причина здивування
- `stableTypeOrdering` — увімкнути в 6.0: у 7 воно дефолт і не
  конфігурується, тому будь-яка залежність від старого порядку типів
  краще виявиться зараз

### PostgreSQL 18 — три речі, які варто взяти

- **`uuidv7()`** — timestamp-ordered UUID. Наші PK на `defaultRandom()`
  (uuidv4) фрагментують B-tree на таблицях із високим темпом вставки:
  `orders`, `order_items`, `payment_events`, `product_views`, `outbox`.
  Для них перейти на uuidv7. Для довідників різниці немає.
- **Generated columns тепер VIRTUAL за замовчуванням.** Наш `search_norm`
  мусить бути **явно `STORED`**, інакше GIN-індекс по ньому не побудується.
  Раніше `STORED` було дефолтом, і цей рядок легко пропустити при апгрейді.
- **`OLD` і `NEW` у `RETURNING`** для `UPDATE`. Прямо корисно для
  умовного звільнення резерву: одним запитом отримуємо і попереднє, і нове
  значення, замість читання до й після.

Docker-образ Postgres усе одно свій (hunspell + ICU), тому мажор
контролюємо самі. Не «останній», а зафіксований 18 із явним планом
апгрейду.

---
## 1. TypeScript — суворість вище за `strict`

`strict: true` — це база, а не мета. Реальну безпеку дають прапорці, яких у
`strict` немає.

```jsonc
// tsconfig.base.json — TS 6.0, з прапорцями під майбутній перехід на 7
{
  "compilerOptions": {
    "strict": true,
    // У TS 7 дефолт []. Перелічуємо явно вже зараз, щоб апгрейд
    // не «загубив» типи Node
    "types": ["node"],
    // У TS 7 дефолт і не конфігурується — вмикаємо заздалегідь
    "stableTypeOrdering": true,

    // Найважливіший прапорець у цьому переліку.
    // arr[0] стає T | undefined, row.name — теж.
    // Без нього половина «типізованого» коду бреше:
    // items[i].price виглядає безпечним і падає в рантаймі.
    "noUncheckedIndexedAccess": true,

    // { a?: string } більше не приймає { a: undefined }.
    // Важливо для partial-апдейтів у Drizzle: інакше "очистити поле"
    // і "не чіпати поле" виглядають однаково.
    "exactOptionalPropertyTypes": true,

    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,

    // import type обов'язковий явно — прибирає сюрпризи зі side-effect
    // імпортами й циклічними залежностями
    "verbatimModuleSyntax": true,
    "isolatedModules": true,

    // Забороняє TS enum, namespace, parameter properties —
    // усе, що не стирається. Ми їх не використовуємо (pgEnum з Drizzle —
    // це функція, не TS enum), тому прапорець безкоштовний.
    "erasableSyntaxOnly": true,

    "skipLibCheck": true,
    "moduleDetection": "force",
    "target": "ES2024",
    "lib": ["ES2024"],
    "moduleResolution": "bundler"
  }
}
```

`noUncheckedIndexedAccess` дасть кількасот помилок на старті існуючого коду.
Тому він вмикається у фазі 0, коли коду немає.

---

## 2. ESLint — з перевіркою типів, інакше «ніяких any» недосяжне

Правила про `any` без type-aware лінтингу не працюють: `no-explicit-any`
ловить лише явне слово `any`, а не `any`, що приїхав із нетипізованої
бібліотеки. Тому `projectService: true`.

```js
// eslint.config.js (flat config; next lint у 16 не існує)
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // Preset ОБОВ'ЯЗКОВИЙ: сам факт наявності projectService не вмикає
  // type-aware лінтинг. Без цього рядка правила no-unsafe-* тихо не
  // працюють, і ESLint при цьому не падає.
  ...tseslint.configs.strictTypeChecked,
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // ── Заборона any: п'ять правил, не одне ────────────────────
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',

      // ts-expect-error з описом ≥ 20 символів; ts-ignore заборонений
      '@typescript-eslint/ban-ts-comment': ['error', {
        'ts-ignore': true,
        'ts-expect-error': { descriptionFormat: '^: .{20,}$' },
      }],

      // ── Асинхронність: для платежів це не стиль, а коректність ──
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/require-await': 'error',
      '@typescript-eslint/return-await': ['error', 'always'],

      // Новий статус у enum → всі switch падають на білді.
      // Прямо потрібне для order_status і payment_status.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',

      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'warn',
    },
  },
);
```

`strict-boolean-expressions` — свідомо **не** вмикаю. З
`noUncheckedIndexedAccess` воно дає стільку шуму, що люди починають писати
`!!x` механічно, і сенс губиться.

### Правила, специфічні для цього проєкту

Ось де лінтер приносить найбільше, бо кодифікує ADR:

```js
// УВАГА: flat config НЕ мерджить опції одного правила між блоками —
// останній блок, що збігся, ПЕРЕЗАПИСУЄ попередній. Перша редакція цього
// файлу мала саме цю помилку: блок `packages/**` затирав заборони для
// `packages/core/**`, і головний запобіжник (глобальний db у домені)
// не працював.
//
// Тому області робимо НЕПЕРЕТИННИМИ, а спільні заборони дублюємо явно.
{
  files: ['packages/core/**'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [
        { group: ['next', 'next/*'], message: 'packages/core не імпортує Next.js. Викликач робить revalidateTag, не домен.' },
        // Та сама помилка №1 зі списку пасток у CLAUDE.md
        { group: ['@store/db/client'], message: 'Приймай tx параметром. Глобальний db у домені = частковий коміт.' },
      ],
    }],
  },
},
{
  // Явно виключаємо core, щоб не затерти блок вище
  files: ['packages/**', 'apps/worker/**'],
  ignores: ['packages/core/**'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{ group: ['next/cache'], message: 'revalidateTag живе в apps/web. Воркер інвалідує через outbox (ADR-8).' }],
    }],
  },
},
{
  // process.env читається ЛИШЕ через валідований модуль (ADR-10)
  files: ['**/*.ts', '**/*.tsx'],
  // Виняток звужений до конкретного модуля, не будь-якого env.ts
  ignores: ['packages/shared/src/env.server.ts'],
  rules: {
    'no-restricted-properties': ['error', {
      object: 'process', property: 'env',
      message: 'Читай через @store/shared/env — він валідований zod і падає на старті.',
    }],
  },
},
{
  // Заборона hex у компонентах (ADR-21)
  files: ['apps/web/**/*.tsx'],
  rules: {
    'no-restricted-syntax': ['error', {
      selector: 'Literal[value=/#[0-9a-fA-F]{3,8}/]',
      message: 'Використовуй семантичний токен (--surface, --text-primary), не hex.',
    }],
  },
}
```

Плюс: `eslint-plugin-jsx-a11y` (у фазі 12 є критерій a11y — краще ловити
одразу), `eslint-plugin-drizzle` (ловить `delete`/`update` без `where` —
для нас це буквально знищення даних), `eslint-plugin-i18next` для заборони
хардкоджених рядків у JSX.

### Гроші як branded type

Лінтер не зловить `price * quantity` з переплутаними одиницями. Це ловить
система типів:

Реалізація — `packages/shared/src/money.ts` (`@store/shared/money`):

- `money(n)` — єдиний конструктор, `Number.isSafeInteger`, інакше `RangeError`;
- `add`, `subtract`, `sum`, `multiply(m, ціла кількість)`;
- `percentOf(m, percent, 'floor' | 'half-up')` — округлення завжди явне;
- `allocate(total, weights)` — largest remainder (ADR-15), основа для
  `core/pricing`;
- `parseHryvnias('1 299,50')` без `parseFloat`, `formatMoney(m, 'uk' | 'en')`.

Brand не забороняє операторів (`m / 3` компілюється), тому поверх нього
лінт-правило `money/no-arithmetic` (`eslint-rules/money.js`): `+ - * / %`
і унарний мінус над `Money` поза `money.ts` — помилка. Разом це робить
ADR-1 інваріантом, а не побажанням.

---

## 3. Prettier

Не було зовсім. ESLint і Prettier не конфліктують, якщо форматування
повністю віддане Prettier (`eslint-config-prettier` вимикає стилістичні
правила ESLint).

```jsonc
// .prettierrc.json
{
  "singleQuote": true,
  "semi": true,
  "trailingComma": "all",
  "printWidth": 100,
  "plugins": ["prettier-plugin-tailwindcss"]  // сортує класи Tailwind
}
```

Плюс `.editorconfig`, `.vscode/settings.json` (formatOnSave, ESLint fix on
save) і `.vscode/extensions.json` із рекомендаціями — щоб у редакторі не
довелося налаштовувати вручну.

---

## 4. Git-хуки — lefthook

Lefthook, а не husky: один бінарник, паралельне виконання, нормально працює
з монорепо.

```yaml
# lefthook.yml
pre-commit:
  parallel: true
  commands:
    format: { glob: '*.{ts,tsx,json,md,css}', run: 'prettier --write {staged_files}', stage_fixed: true }
    lint:   { glob: '*.{ts,tsx}', run: 'eslint --fix --max-warnings 0 {staged_files}', stage_fixed: true }
    # Секрети не мають потрапляти в історію: з git їх не видалити
    secrets: { run: 'gitleaks protect --staged --redact' }

pre-push:
  parallel: true
  commands:
    typecheck: { run: 'pnpm turbo typecheck' }
    unit:      { run: 'pnpm turbo test:unit --filter=...[origin/main]' }

commit-msg:
  commands:
    commitlint: { run: 'pnpm commitlint --edit {1}' }
```

Conventional commits через commitlint — не для семантичного версіонування
(ми не публікуємо пакети), а щоб історія читалася при розборі інциденту.

Інтеграційні тести й e2e у хуках **не** запускаються: pre-push мусить
залишатися швидким, інакше його починають обходити через `--no-verify`.

---

## 5. Тести

### Три рівні, різні виконавці

```ts
// vitest.config.ts — projects, не один конфіг
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', environment: 'node', include: ['**/*.unit.test.ts'] } },
      {
        test: {
          name: 'integration',
          include: ['**/*.int.test.ts'],
          globalSetup: './test/pg-container.ts',
          // Транзакції й локи не паралеляться через один pool
          poolOptions: { threads: { singleThread: false } },
          testTimeout: 30_000,
        },
      },
    ],
  },
});
```

### Інтеграційні — на реальному Postgres, без винятків

Testcontainers піднімає **наш** образ (із hunspell і ICU), не офіційний
`postgres:16`. Інакше тести не перевіряють тригер `search_vector` і
українське сортування.

Швидка ізоляція через template-базу:

```ts
// один раз: контейнер + міграції у базу store_template
// на кожен тест-файл: CREATE DATABASE test_x TEMPLATE store_template
```

Це на порядок швидше за прогін міграцій для кожного файлу й дає повну
ізоляцію без транзакційних трюків, які ламають тестування самих транзакцій.

**Що заборонено в інтеграційних тестах:**

- Мокати БД. Сенс саме в реальній.
- Fake timers для перевірки протермінувань. `expires_at` рахує Postgres
  (ADR-17), тому тест зсуває `now()` через `SET` або пише минулу дату, а не
  підмінює час у Node.
- Один пул з'єднань для перевірки гонок. Конкурентність вимагає **окремих**
  з'єднань і бар'єрів синхронізації, інакше два «паралельні» запити просто
  виконаються послідовно й тест буде зеленим ні про що.

### Покриття — per-package, не загальне

```ts
thresholds: {
  'packages/core/src/pricing/**':   { lines: 95, branches: 90 },
  'packages/core/src/inventory/**': { lines: 95, branches: 90 },
  'packages/payments/**':           { lines: 90, branches: 85 },
  global:                           { lines: 60 },
}
```

Загальний відсоток по монорепо нічого не означає: 80% із покритою розміткою
й непокритим розподілом знижок гірше за 60% із навпаки.

---

## 6. CI

Джоби, які мусять бути required checks:

| Джоб | Що ловить |
|---|---|
| `format` | `prettier --check` |
| `lint` | ESLint `--max-warnings 0` |
| `typecheck` | TS по всіх пакетах |
| `test:unit` | домен |
| `test:integration` | Postgres у сервісі, реальні транзакції й локи |
| `migrate:fresh` | **порожня** БД + усі міграції. Ловить те, чого `drizzle-kit check` не ловить: невиконуваний SQL, тригери, складені FK, порядок extensions |
| `migrate:upgrade` | копія попередньої схеми + нові міграції |
| `migrate:safety` | `squawk` на дангерні DDL — `ALTER TABLE` з блокуванням на великій таблиці |
| `build` | `next build` (Turbopack, без кастомного webpack) |
| `test:e2e` | Playwright, happy path checkout |
| `secrets` | `gitleaks` + `grep` по `.next/static` на патерни ключів |
| `boundaries` | `dependency-cruiser`: `core` не залежить від Next, немає циклів |
| `knip` | невикористані залежності, експорти, файли |
| `size` | `size-limit` на клієнтський бандл |
| `lighthouse` | Lighthouse CI на PLP і PDP: Performance ≥ 85, SEO = 100 |
| `ai-sync` | дзеркала AI-конфігів синхронні (`AI_SETUP.md`) |

Обов'язково: `concurrency: cancel-in-progress`,
`pnpm install --frozen-lockfile`, Turborepo remote cache, `turbo --affected`
для тестів у PR і повний прогін на `main`.

---

## 7. Залежності

- **Renovate** із групуванням: patch dev-залежностей — автомердж після
  зелених тестів; major — окремий PR із changelog.
- **pnpm 10 блокує postinstall-скрипти за замовчуванням.** Дозволені
  перелічуються явно в `onlyBuiltDependencies` (нам потрібен `sharp`).
  Це найдешевший захист від supply-chain, тому список тримаємо коротким.
- `pnpm audit --audit-level high` у CI.
- `.npmrc`: `engine-strict=true`, і **ніколи** `shamefully-hoist` — воно
  знищує головну перевагу pnpm (див. `CLAUDE.md` §7).

---

## 8. Валідація env — падати на старті

```ts
// packages/shared/env.ts — єдине місце, де читається process.env
const schema = z.object({
  APP_ENV: z.enum(['local', 'staging', 'production']),
  DATABASE_URL: z.string().url(),
  MONO_PLATA_TOKEN: z.string().min(1),
  EMAIL_TO_OVERRIDE: z.string().email().optional(),
  // ...
}).superRefine((v, ctx) => {
  // Не дати staging тихо розсилати листи реальним клієнтам
  if (v.APP_ENV !== 'production' && !v.EMAIL_TO_OVERRIDE) {
    ctx.addIssue({ code: 'custom', message: 'EMAIL_TO_OVERRIDE обов\'язковий поза production' });
  }
});

export const env = schema.parse(process.env);
```

Це те, що робить `ENVIRONMENTS.md` виконуваним, а не документацією. І
причина, чому `no-restricted-properties` на `process.env` стоїть у лінтері.

---

## 9. Скрипти

```jsonc
{
  "dev": "turbo dev",
  "build": "turbo build",
  "typecheck": "turbo typecheck",
  "lint": "eslint . --max-warnings 0",
  "format": "prettier --write .",
  "format:check": "prettier --check .",
  "test": "vitest run --project unit",
  "test:int": "vitest run --project integration",
  "test:e2e": "playwright test",
  "db:migrate": "drizzle-kit migrate",
  "db:seed": "tsx packages/db/seed/index.ts",
  "db:studio": "drizzle-kit studio",
  "verify": "turbo typecheck lint test && pnpm format:check",
  "ai:sync": "tsx scripts/sync-ai-config.ts",
  "ai:check": "tsx scripts/sync-ai-config.ts --check"
}
```

`pnpm verify` — одна команда перед комітом. Вона ж у `CLAUDE.md` як
definition of done.

### Migrations and locks (note from phase 2, in English)

The migrator runs every pending migration in ONE transaction, so every lock a statement takes
is held until the whole run commits. `ADD CONSTRAINT ... NOT VALID` followed by `VALIDATE
CONSTRAINT` in the same migration therefore gives no lock benefit (migrations 0007 and 0008 use
the pattern, but on tables that are small before launch, and their header comment overstates
it; a committed migration is never edited). When a migration has to touch a large table, give
the steps separate journal entries, or run them with a non-transactional runner, so the lock of
one step is released before the next starts.

### Migration 0009 precondition (fiscal uniqueness, phase 4)

Migration `0009_fiscal_uniqueness_reconcile_rotation` creates unique indexes. If the target
database already holds duplicates the whole migration fails (the migrator runs everything pending
in one transaction, so nothing is half applied; `packages/db/test/upgrade-0009.int.test.ts` proves
it). Before deploying to a database that ran the phase 3 code, both of these must return no rows:

```sql
SELECT order_id FROM fiscal_documents WHERE kind = 'sale' GROUP BY 1 HAVING count(*) > 1;
SELECT refund_operation_id FROM fiscal_documents
 WHERE kind = 'return' AND refund_operation_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1;
```

The migrator holds the index locks until commit and `CREATE INDEX CONCURRENTLY` cannot run inside
it: a large `payment_attempts` later needs a separate non-transactional step in the runbook.

### Admin accounts (phase 4)

There is no public sign-up. Local: `pnpm admin:seed-local` creates `owner@example.test` (test
credentials in `scripts/admin-user.ts`, refused outside `APP_ENV=local`); sign in at `/admin/login`
and set up TOTP on the first login. Any environment:
`printf %s "$PASSWORD" | pnpm admin:create --email=... --role=owner|admin|manager|content` (the
password is read from stdin, never an argument). `AUTH_SECRET` (32+ characters) must be set, or
nothing signs in. Access control per mutation: `docs/SECURITY.md`.

On a deployed environment (staging, production) the deployed images cannot run that script (the
web image is a standalone build, the migrate image holds only the db package), so the compose file
has a one-off `admin` service behind the `tools` profile (`scripts/admin.Dockerfile`). A deploy
never builds or starts it. It gets exactly the web service's environment (role `store_app`, no
DDL). On the server, over SSH:

```bash
# 1. Staging and production run on the same server: list every deployed web container with its
#    compose project, then pick the one you mean.
docker ps --filter label=com.docker.compose.service=web \
  --format '{{.Names}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}'
WEB=<the web container name of the environment you mean>
# Confirm it is that environment: prints only APP_ENV (no secret).
docker inspect "$WEB" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^APP_ENV='
DIR=$(docker inspect "$WEB" --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}')
PROJECT=$(docker inspect "$WEB" --format '{{ index .Config.Labels "com.docker.compose.project" }}')
FILES=$(docker inspect "$WEB" --format '{{ index .Config.Labels "com.docker.compose.project.config_files" }}')
cd "$DIR"

# 2. Type the password twice without echo (no recovery for a typo: `create` cannot reset).
IFS= read -rsp 'Password: ' PASSWORD; echo
IFS= read -rsp 'Again: ' AGAIN; echo
[ "$PASSWORD" = "$AGAIN" ] && echo match || echo 'MISMATCH: start step 2 again'
unset AGAIN

# 3. Only after "match": run the one-off service. --build refreshes the image to the deployed code,
#    --no-deps never touches the running Postgres (and fails if the project name is wrong).
printf %s "$PASSWORD" | docker compose -p "$PROJECT" $(printf -- '-f %s ' ${FILES//,/ }) \
  run --build --no-deps --rm -T admin create --email=you@example.com --role=owner
unset PASSWORD
```

These are bash commands (the server's default shell): `${FILES//,/ }` does not split in zsh. The
first run builds the image (a few minutes, on the server: run it outside busy hours on
production); later runs reuse the cache. `unlock --email=...` works the same way (no password,
same `--build --no-deps`). `create` refuses an address that already exists: it does not reset a
password. The compose `.env` must be the one Dokploy uses for the deployment (it sits in that
folder); if the `docker compose` call reports unset variables, add `--env-file <that .env>`. A
missing `APP_ENV` stops the call before any container starts. Then sign in at `/admin/login`, set
up TOTP and keep the ten recovery codes.

### Photo upload (phase 4)

`packages/media`: `processImage` (sharp: sniff, caps, orientation, WebP and AVIF at 320, 800 and 1600),
`createStorage` (S3 API with a hand-written SigV4 signer) and a fake S3 (`test/fake-s3.ts`) that verifies the
signature. `sharp` is a native module: it is in `serverExternalPackages` and approved in
`pnpm-workspace.yaml`. Environment: `R2_*`, optional `R2_ENDPOINT`, `MEDIA_PUBLIC_BASE_URL`. Security notes:
`docs/SECURITY.md`, "Uploads".

### Migration 0012 precondition (variant barcodes, phase 4)

`0012_variant_barcode_unique` creates a unique index on `product_variants.barcode` (where not null). If
the target database already holds two variants with the same barcode the migration fails as a whole
(see the note on 0009). Before deploying to a database that has barcodes, this must return no rows:

```sql
SELECT barcode FROM product_variants WHERE barcode IS NOT NULL GROUP BY 1 HAVING count(*) > 1;
```


## A migration that stops on old data (blog 0028 and 0029)

A migration that guards a new rule stops with a message and the ids of the rows that break it (`RAISE EXCEPTION ... DETAIL`). The
run is one transaction, so nothing is half applied and nothing is recorded. Fix the listed rows by id (with `psql`, on a snapshot
first), then run `pnpm db:migrate` again.
