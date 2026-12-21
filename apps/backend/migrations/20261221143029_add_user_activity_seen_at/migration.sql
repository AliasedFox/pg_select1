ALTER TABLE "users" ADD COLUMN "activity_seen_at" timestamp(3) with time zone;--> statement-breakpoint
-- Everyone signed up before has seen what alerts did so far, so the bell doesn't start out full.
UPDATE "users" SET "activity_seen_at" = now();
