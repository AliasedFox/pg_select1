CREATE TABLE "saved_query_revisions" (
	"id" uuid PRIMARY KEY,
	"saved_query_id" uuid NOT NULL,
	"field" text NOT NULL,
	"value" text,
	"user_id" uuid,
	"created_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "saved_query_revisions_field_check" CHECK ("field" IN ('sql', 'name', 'description', 'scope'))
);
--> statement-breakpoint
CREATE INDEX "saved_query_revisions_saved_query_id_created_at_idx" ON "saved_query_revisions" ("saved_query_id","created_at");--> statement-breakpoint
CREATE INDEX "saved_query_revisions_user_id_idx" ON "saved_query_revisions" ("user_id");--> statement-breakpoint
ALTER TABLE "saved_query_revisions" ADD CONSTRAINT "saved_query_revisions_saved_query_id_fkey" FOREIGN KEY ("saved_query_id") REFERENCES "saved_queries"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "saved_query_revisions" ADD CONSTRAINT "saved_query_revisions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
-- Each query saved before its history was kept starts it with what it is now, by its owner, as of its last change.
INSERT INTO "saved_query_revisions" ("id", "saved_query_id", "field", "value", "user_id", "created_at")
SELECT gen_random_uuid(), q."id", f."field", f."value", q."owner_id", q."updated_at"
FROM "saved_queries" q
CROSS JOIN LATERAL (VALUES ('sql', q."sql"), ('name', q."name"), ('description', q."description"), ('scope', q."scope")) AS f("field", "value")
WHERE f."field" <> 'description' OR f."value" IS NOT NULL;
