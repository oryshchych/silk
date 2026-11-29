CREATE TABLE "product_pairs" (
	"product_id" uuid NOT NULL,
	"partner_id" uuid NOT NULL,
	"co_orders" integer NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_pairs_product_id_partner_id_pk" PRIMARY KEY("product_id","partner_id"),
	CONSTRAINT "product_pairs_distinct" CHECK ("product_pairs"."product_id" <> "product_pairs"."partner_id"),
	CONSTRAINT "product_pairs_count" CHECK ("product_pairs"."co_orders" >= 1)
);
--> statement-breakpoint
ALTER TABLE "product_pairs" ADD CONSTRAINT "product_pairs_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_pairs" ADD CONSTRAINT "product_pairs_partner_id_products_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_pairs_rank_idx" ON "product_pairs" USING btree ("product_id","co_orders" DESC NULLS LAST);