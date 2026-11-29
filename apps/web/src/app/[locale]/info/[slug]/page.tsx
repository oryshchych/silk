import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { applyAutoLinks } from '@store/shared/auto-links';
import { isInfoSlug } from '@store/shared/cms';
import { buildBreadcrumbList } from '@store/shared/schema-org';
import { buildAlternates } from '@store/shared/seo';

import { Breadcrumbs } from '@/components/breadcrumbs';
import { JsonLd } from '@/components/json-ld';
import { LegalBody } from '@/components/legal-body';
import { SiteShell } from '@/components/site-shell';
import { resolveLocale } from '@/i18n/locale';
import { getCachedKeywords, getCachedPage, pageDescription } from '@/lib/cms';
import { pageMetadata } from '@/lib/metadata';
import { href, paths } from '@/lib/paths';
import { getSiteUrl } from '@/lib/site-url';

type Props = PageProps<'/[locale]/info/[slug]'>;

// ISR like the blog and legal pages: the same page for every visitor. The proxy answers an unknown address with the 404 page before this
// route; `pages:{slug}` and `link-keywords` refresh it.
export const revalidate = 300;

export function generateStaticParams(): { locale: string; slug: string }[] {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: segment, slug } = await params;
  const { locale, known } = resolveLocale(segment);
  if (!known || !isInfoSlug(slug)) return {};
  const page = await getCachedPage(slug, locale);
  if (page === null) return {};
  const meta = await getTranslations({ locale, namespace: 'meta' });
  const alternates = buildAlternates({
    siteUrl: await getSiteUrl(),
    locale,
    path: paths.info(slug),
  });
  return pageMetadata({
    title: `${page.metaTitle ?? page.title} | ${meta('siteName')}`,
    description: pageDescription(page),
    locale,
    siteName: meta('siteName'),
    // hreflang only when the page has a body in BOTH languages.
    alternates: page.locales.length === 2 ? alternates : { canonical: alternates.canonical },
    hasCounterpart: page.locales.length === 2,
    index: !page.noindex,
  });
}

export default async function InfoPage({ params }: Props) {
  const { locale: segment, slug } = await params;
  const { locale, known } = resolveLocale(segment);
  if (!known || !isInfoSlug(slug)) notFound();
  const [page, keywords] = await Promise.all([
    getCachedPage(slug, locale),
    getCachedKeywords(locale),
  ]);
  if (page === null) notFound();
  const tn = await getTranslations('nav');
  const siteUrl = await getSiteUrl();
  const local = href(locale, paths.info(slug));
  return (
    <SiteShell locale={locale} path={paths.info(slug)} hasCounterpart={page.locales.length === 2}>
      <JsonLd
        data={buildBreadcrumbList([
          {
            name: tn('home'),
            url: `${siteUrl}${href(locale, paths.home) === '/' ? '' : href(locale, paths.home)}`,
          },
          { name: page.title, url: `${siteUrl}${local}` },
        ])}
      />
      <Breadcrumbs
        locale={locale}
        crumbs={[{ name: tn('home'), path: paths.home }, { name: page.title }]}
      />
      <article className="mt-3 flex max-w-3xl flex-col gap-4">
        <h1 className="font-display text-3xl">{page.title}</h1>
        <LegalBody html={applyAutoLinks(page.bodyHtml, keywords, locale)} />
      </article>
    </SiteShell>
  );
}
