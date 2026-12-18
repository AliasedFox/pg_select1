ALTER TABLE "alerts" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
CREATE INDEX "alerts_folder_id_idx" ON "alerts" ("folder_id");--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "folders" DROP CONSTRAINT "folders_kind_check", ADD CONSTRAINT "folders_kind_check" CHECK ("kind" IN ('query', 'dashboard', 'alert'));