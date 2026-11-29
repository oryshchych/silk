import { listKeywordsAdmin } from '@store/core/cms';
import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';

import { KeywordManager } from '@/components/admin/keyword-manager';
import { LOCALE_COOKIE, parseAdminLocale } from '@/lib/admin/preferences';
import { requirePermission } from '@/lib/admin/session';
import { getDb } from '@/lib/db';

export default async function KeywordsAdminPage() {
  await requirePermission('pages.edit');
  const locale = parseAdminLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = await getTranslations({ locale, namespace: 'admin.pages' });
  const keywords = await listKeywordsAdmin(await getDb());
  return (
    <div>
      <h1 className="text-2xl font-semibold">{t('keywords.title')}</h1>
      <p className="mt-2 max-w-2xl text-text-muted">{t('keywords.intro')}</p>
      <div className="mt-4">
        <KeywordManager keywords={keywords} />
      </div>
    </div>
  );
}
