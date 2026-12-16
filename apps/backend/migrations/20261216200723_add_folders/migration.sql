CREATE TABLE "folders" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"scope" text NOT NULL,
	"parent_id" uuid,
	"owner_id" uuid,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "folders_kind_check" CHECK ("kind" IN ('query', 'dashboard')),
	CONSTRAINT "folders_scope_check" CHECK ("scope" IN ('personal', 'global'))
);
--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
CREATE INDEX "dashboards_folder_id_idx" ON "dashboards" ("folder_id");--> statement-breakpoint
CREATE INDEX "folders_owner_id_idx" ON "folders" ("owner_id");--> statement-breakpoint
CREATE INDEX "folders_parent_id_idx" ON "folders" ("parent_id");--> statement-breakpoint
CREATE INDEX "saved_queries_folder_id_idx" ON "saved_queries" ("folder_id");--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "folders"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE SET NULL;