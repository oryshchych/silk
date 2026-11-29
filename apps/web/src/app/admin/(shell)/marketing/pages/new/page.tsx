import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';

import { PageForm } from '@/components/admin/page-form';
import { LOCALE_COOKIE, parseAdminLocale } from '@/lib/admin/preferences';
import { requirePermission } from '@/lib/admin/session';

export default async function NewPagePage() {
  await requirePermission('pages.edit');
  const locale = parseAdminLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = await getTranslations({ locale, namespace: 'admin.pages' });
  return (
    <div>
      <h1 className="text-2xl font-semibold">{t('createTitle')}</h1>
      <div className="mt-4">
        <PageForm />
      </div>
    </div>
  );
}
