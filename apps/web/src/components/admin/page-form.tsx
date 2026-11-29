'use client';

import { POST_FORM_MAX_BYTES, postPayloadBytes } from '@store/shared/blog';
import { infoPagePath } from '@store/shared/cms';
import type { AdminPageDto } from '@store/shared/dto/cms';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { createPageAction, deletePageAction, updatePageAction } from '@/actions/admin-pages';

import { buttonClass } from './auth-card';
import { CheckField, StatusLine, TextArea, TextField } from './fields';
import { readForm, textOf, useAdminAction } from './use-admin-action';

const F = {
  slug: 'slug',
  titleUk: 'titleUk',
  titleEn: 'titleEn',
  contentUk: 'contentUk',
  contentEn: 'contentEn',
  metaTitleUk: 'metaTitleUk',
  metaTitleEn: 'metaTitleEn',
  metaDescriptionUk: 'metaDescriptionUk',
  metaDescriptionEn: 'metaDescriptionEn',
  isActive: 'isActive',
  noindex: 'noindex',
} as const;

const TEXT_FIELDS = [
  'titleUk',
  'titleEn',
  'contentUk',
  'contentEn',
  'metaTitleUk',
  'metaTitleEn',
  'metaDescriptionUk',
  'metaDescriptionEn',
] as const;

/** The text of the form as the action receives it (the same object the size is measured on). */
function textOfForm(data: FormData): Record<string, string> {
  return Object.fromEntries(TEXT_FIELDS.map((name) => [name, textOf(data, name)]));
}

export function PageForm({ existing }: { existing?: AdminPageDto }) {
  const t = useTranslations('admin.pages');
  const router = useRouter();
  const { message, pending, run } = useAdminAction();
  // The whole page travels in ONE request the proxy caps at 64 KB: count it, refuse above the ceiling.
  const [bytes, setBytes] = useState(0);
  const tooLarge = bytes > POST_FORM_MAX_BYTES;
  return (
    <form
      className="flex max-w-3xl flex-col gap-3"
      onChange={(event) => {
        setBytes(postPayloadBytes(textOfForm(readForm(event.currentTarget))));
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const data = readForm(event.currentTarget);
        if (postPayloadBytes(textOfForm(data)) > POST_FORM_MAX_BYTES) return;
        const body = {
          ...textOfForm(data),
          noindex: data.get(F.noindex) !== null,
          isActive: data.get(F.isActive) !== null,
        };
        let createdId: string | null = null;
        run(
          async () => {
            if (existing !== undefined) return await updatePageAction({ ...body, id: existing.id });
            const created = await createPageAction({ ...body, slug: textOf(data, F.slug) });
            if (created.ok) createdId = created.data.id;
            return created;
          },
          t('saved'),
          () => {
            if (existing === undefined) {
              router.push(
                createdId === null
                  ? '/admin/marketing/pages'
                  : `/admin/marketing/pages/${createdId}`,
              );
            } else {
              router.refresh();
            }
          },
        );
      }}
    >
      {existing === undefined ? (
        <TextField
          label={t('fields.slug')}
          name={F.slug}
          hint={t('slugHint')}
          maxLength={120}
          required
        />
      ) : (
        <p>
          <strong>{infoPagePath(existing.slug)}</strong>
        </p>
      )}
      <TextField
        label={t('fields.titleUk')}
        name={F.titleUk}
        defaultValue={existing?.titleUk}
        maxLength={300}
        required
      />
      <TextField
        label={t('fields.titleEn')}
        name={F.titleEn}
        defaultValue={existing?.titleEn}
        maxLength={300}
        required
      />
      <TextArea
        label={t('fields.contentUk')}
        name={F.contentUk}
        hint={t('markdownHint')}
        defaultValue={existing?.contentUk}
        rows={14}
      />
      <TextArea
        label={t('fields.contentEn')}
        name={F.contentEn}
        hint={t('markdownHint')}
        defaultValue={existing?.contentEn}
        rows={14}
      />
      <TextField
        label={t('fields.metaTitleUk')}
        name={F.metaTitleUk}
        defaultValue={existing?.metaTitleUk}
        maxLength={200}
      />
      <TextField
        label={t('fields.metaTitleEn')}
        name={F.metaTitleEn}
        defaultValue={existing?.metaTitleEn}
        maxLength={200}
      />
      <TextArea
        label={t('fields.metaDescriptionUk')}
        name={F.metaDescriptionUk}
        defaultValue={existing?.metaDescriptionUk}
        maxLength={400}
        rows={2}
      />
      <TextArea
        label={t('fields.metaDescriptionEn')}
        name={F.metaDescriptionEn}
        defaultValue={existing?.metaDescriptionEn}
        maxLength={400}
        rows={2}
      />
      <CheckField
        label={t('fields.isActive')}
        name={F.isActive}
        defaultChecked={existing?.isActive ?? false}
      />
      <CheckField
        label={t('fields.noindex')}
        name={F.noindex}
        defaultChecked={existing?.noindex ?? false}
      />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending || tooLarge} className={buttonClass}>
          {t('save')}
        </button>
        {existing === undefined ? null : (
          <button
            type="button"
            disabled={pending}
            className={buttonClass}
            onClick={() => {
              if (!window.confirm(t('confirmDelete'))) return;
              run(
                async () => await deletePageAction({ id: existing.id }),
                t('deleted'),
                () => {
                  router.push('/admin/marketing/pages');
                },
              );
            }}
          >
            {t('delete')}
          </button>
        )}
      </div>
      <p aria-live="polite" className={tooLarge ? 'text-danger' : 'text-sm text-text-muted'}>
        {tooLarge
          ? t('tooLarge', { max: POST_FORM_MAX_BYTES })
          : t('sizeCounter', { used: bytes, max: POST_FORM_MAX_BYTES })}
      </p>
      <StatusLine message={message} />
    </form>
  );
}
