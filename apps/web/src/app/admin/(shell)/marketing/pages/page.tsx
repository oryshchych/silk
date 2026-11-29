import { listPagesAdmin } from '@store/core/cms';
import { infoPagePath } from '@store/shared/cms';
import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';

import { LOCALE_COOKIE, parseAdminLocale } from '@/lib/admin/preferences';
import { requirePermission } from '@/lib/admin/session';
import { getDb } from '@/lib/db';

export default async function PagesAdminPage() {
  await requirePermission('pages.edit');
  const locale = parseAdminLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = await getTranslations({ locale, namespace: 'admin.pages' });
  const pages = await listPagesAdmin(await getDb());
  return (
    <div>
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="mt-2 max-w-2xl text-text-muted">{t('intro')}</p>
      <p className="mt-3 flex gap-4">
        <a
          href="/admin/marketing/pages/new"
          className="inline-flex min-h-11 items-center underline"
        >
          {t('create')}
        </a>
        <a
          href="/admin/marketing/pages/keywords"
          className="inline-flex min-h-11 items-center underline"
        >
          {t('keywordsLink')}
        </a>
      </p>
      {pages.length === 0 ? <p className="mt-4">{t('empty')}</p> : null}
      <ul className="mt-4 flex flex-col gap-3">
        {pages.map((page) => (
          <li key={page.id} className="rounded-md border border-border p-3">
            <a
              href={`/admin/marketing/pages/${page.id}`}
              className="inline-flex min-h-11 items-center underline"
            >
              {locale === 'en' ? page.titleEn : page.titleUk}
            </a>
            <p className="text-sm text-text-muted">
              {infoPagePath(page.slug)} · {page.isActive ? t('states.active') : t('states.draft')}
              {` · ${page.hasUk ? 'UK' : '—'} ${page.hasEn ? 'EN' : '—'}`}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
