ALTER TABLE "dashboards" ALTER COLUMN "scope" SET DEFAULT 'private';--> statement-breakpoint
ALTER TABLE "saved_queries" ALTER COLUMN "scope" SET DEFAULT 'private';--> statement-breakpoint
ALTER TABLE "dashboards" DROP CONSTRAINT "dashboards_scope_check";--> statement-breakpoint
ALTER TABLE "saved_queries" DROP CONSTRAINT "saved_queries_scope_check";--> statement-breakpoint
ALTER TABLE "folders" DROP CONSTRAINT "folders_scope_check";--> statement-breakpoint
-- personal is now private, and global public.
UPDATE "dashboards" SET "scope" = CASE "scope" WHEN 'personal' THEN 'private' ELSE 'public' END;--> statement-breakpoint
UPDATE "saved_queries" SET "scope" = CASE "scope" WHEN 'personal' THEN 'private' ELSE 'public' END;--> statement-breakpoint
UPDATE "folders" SET "scope" = CASE "scope" WHEN 'personal' THEN 'private' ELSE 'public' END;--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_scope_check" CHECK ("scope" IN ('private', 'public'));--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_scope_check" CHECK ("scope" IN ('private', 'public'));--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_scope_check" CHECK ("scope" IN ('private', 'public'));
