CREATE TABLE "alert_events" (
	"id" uuid PRIMARY KEY,
	"alert_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"row_count" integer,
	"truncated" boolean DEFAULT false NOT NULL,
	"error" text,
	"created_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "alert_events_kind_check" CHECK ("kind" IN ('triggered', 'resolved', 'error'))
);
--> statement-breakpoint
CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"scope" text DEFAULT 'private' NOT NULL,
	"saved_query_id" uuid NOT NULL,
	"interval_minutes" integer NOT NULL,
	"trigger_when" text NOT NULL,
	"state" text,
	"last_run_at" timestamp(3) with time zone,
	"last_error" text,
	"owner_id" uuid,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "alerts_scope_check" CHECK ("scope" IN ('private', 'public')),
	CONSTRAINT "alerts_trigger_when_check" CHECK ("trigger_when" IN ('rows', 'empty')),
	CONSTRAINT "alerts_state_check" CHECK ("state" IN ('ok', 'triggered', 'error')),
	CONSTRAINT "alerts_interval_minutes_check" CHECK (interval_minutes IN (5, 15, 30, 60, 240, 1440))
);
--> statement-breakpoint
CREATE INDEX "alert_events_alert_id_created_at_idx" ON "alert_events" ("alert_id","created_at");--> statement-breakpoint
CREATE INDEX "alert_events_created_at_idx" ON "alert_events" ("created_at");--> statement-breakpoint
CREATE INDEX "alerts_owner_id_idx" ON "alerts" ("owner_id");--> statement-breakpoint
CREATE INDEX "alerts_saved_query_id_idx" ON "alerts" ("saved_query_id");--> statement-breakpoint
ALTER TABLE "alert_events" ADD CONSTRAINT "alert_events_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_saved_query_id_fkey" FOREIGN KEY ("saved_query_id") REFERENCES "saved_queries"("id") ON DELETE CASCADE;