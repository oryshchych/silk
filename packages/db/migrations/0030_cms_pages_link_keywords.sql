-- Phase 11 (CMS pages and automatic internal links). `pages` had no writer before, so normally it is empty; a row that breaks the
-- new slug, length or "active needs text" rules STOPS the migration with the ids (a slug is a public address: nothing is rewritten
-- silently); fix those rows by hand and run `pnpm db:migrate` again (the failed run rolled back completely). `link_keywords` is new.
-- The tables are tiny; snapshot `pages` before applying.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "pages" WHERE "slug" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length("slug") > 120
      OR char_length(coalesce("content_uk", '')) > 100000 OR char_length(coalesce("content_en", '')) > 100000
      OR ("is_active" AND btrim(coalesce("content_uk", '')) = '' AND btrim(coalesce("content_en", '')) = '')) THEN
    RAISE EXCEPTION '0030: a CMS page breaks the new slug, length or active-needs-text rules; fix it by hand before migrating'
      USING DETAIL = (SELECT string_agg("id"::text, ',' ORDER BY "id") FROM "pages" WHERE "slug" !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
        OR length("slug") > 120 OR char_length(coalesce("content_uk", '')) > 100000 OR char_length(coalesce("content_en", '')) > 100000
        OR ("is_active" AND btrim(coalesce("content_uk", '')) = '' AND btrim(coalesce("content_en", '')) = ''));
  END IF;
END
$$;
--> statement-breakpoint
CREATE TABLE "link_keywords" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"locale" varchar(5) NOT NULL,
	"keyword" varchar(60) NOT NULL,
	"target_path" varchar(200) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_keywords_locale" CHECK ("link_keywords"."locale" IN ('uk', 'en')),
	CONSTRAINT "link_keywords_keyword" CHECK ("link_keywords"."keyword" ~ '^[A-Za-z0-9\u0400-\u04FF][A-Za-z0-9\u0400-\u04FF \u0027\u2019-]{0,58}[A-Za-z0-9\u0400-\u04FF]$'),
	CONSTRAINT "link_keywords_target" CHECK ("link_keywords"."target_path" ~ '^/(product|category)/[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "link_keywords_uq" ON "link_keywords" USING btree ("locale",lower("keyword"));--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_slug_format" CHECK ("pages"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("pages"."slug") <= 120);--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_content_length" CHECK (
    char_length(coalesce("pages"."content_uk", '')) <= 100000 AND char_length(coalesce("pages"."content_en", '')) <= 100000
  );--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_active_has_body" CHECK (
    NOT "pages"."is_active" OR btrim(coalesce("pages"."content_uk", '')) <> '' OR btrim(coalesce("pages"."content_en", '')) <> ''
  );