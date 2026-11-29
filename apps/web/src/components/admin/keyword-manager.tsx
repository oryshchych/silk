'use client';

import type { LinkKeywordDto } from '@store/shared/dto/cms';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';

import { createKeywordAction, deleteKeywordAction } from '@/actions/admin-pages';

import { buttonClass } from './auth-card';
import { SelectField, StatusLine, TextField } from './fields';
import { readForm, textOf, useAdminAction } from './use-admin-action';

const F = { locale: 'locale', keyword: 'keyword', targetPath: 'targetPath' } as const;
const LOCALE_UK = 'uk';
const LOCALE_EN = 'en';

/** The automatic-link keywords: a list with a delete button and a form for a new one. */
export function KeywordManager({ keywords }: { keywords: LinkKeywordDto[] }) {
  const t = useTranslations('admin.pages.keywords');
  const router = useRouter();
  const { message, pending, run } = useAdminAction();
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = readForm(form);
          run(
            async () =>
              await createKeywordAction({
                locale: textOf(data, F.locale),
                keyword: textOf(data, F.keyword),
                targetPath: textOf(data, F.targetPath),
              }),
            t('saved'),
            () => {
              form.reset();
              router.refresh();
            },
          );
        }}
      >
        <SelectField
          label={t('locale')}
          name={F.locale}
          options={[
            { value: LOCALE_UK, label: t('uk') },
            { value: LOCALE_EN, label: t('en') },
          ]}
        />
        <TextField label={t('keyword')} name={F.keyword} maxLength={60} required />
        <TextField
          label={t('targetPath')}
          name={F.targetPath}
          hint={t('targetHint')}
          maxLength={200}
          required
        />
        <button type="submit" disabled={pending} className={buttonClass}>
          {t('add')}
        </button>
        <StatusLine message={message} />
      </form>
      {keywords.length === 0 ? <p>{t('empty')}</p> : null}
      <ul className="flex flex-col gap-2">
        {keywords.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3"
          >
            <span>
              {t('item', { keyword: item.keyword, locale: item.locale, target: item.targetPath })}
              {item.targetLive ? '' : t('hiddenSuffix')}
            </span>
            <button
              type="button"
              disabled={pending}
              className={buttonClass}
              onClick={() => {
                run(
                  async () => await deleteKeywordAction({ id: item.id }),
                  t('deleted'),
                  () => {
                    router.refresh();
                  },
                );
              }}
            >
              {t('delete')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
