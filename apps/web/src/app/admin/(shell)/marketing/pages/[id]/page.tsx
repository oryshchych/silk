import { getPageAdmin } from '@store/core/cms';
import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { z } from 'zod';

import { PageForm } from '@/components/admin/page-form';
import { LOCALE_COOKIE, parseAdminLocale } from '@/lib/admin/preferences';
import { requirePermission } from '@/lib/admin/session';
import { getDb } from '@/lib/db';

export default async function EditPagePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('pages.edit');
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const locale = parseAdminLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = await getTranslations({ locale, namespace: 'admin.pages' });
  const page = await getPageAdmin(await getDb(), id.data);
  if (page === null) notFound();
  return (
    <div>
      <h1 className="text-2xl font-semibold">{t('editTitle')}</h1>
      <div className="mt-4">
        <PageForm existing={page} />
      </div>
    </div>
  );
}
