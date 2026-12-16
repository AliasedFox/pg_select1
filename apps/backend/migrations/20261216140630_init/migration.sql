CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY,
	"user_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"password" text,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp(3) with time zone,
	"refresh_token_expires_at" timestamp(3) with time zone,
	"scope" text,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL CONSTRAINT "connections_name_key" UNIQUE,
	"host" text NOT NULL,
	"port" integer NOT NULL,
	"fdw_host_override" text,
	"fdw_port_override" integer,
	"database" text NOT NULL,
	"username" text NOT NULL,
	"encrypted_password" text,
	"ssl_mode" text DEFAULT 'require' NOT NULL,
	"visible" boolean DEFAULT false NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "connections_ssl_mode_check" CHECK ("ssl_mode" IN ('disable', 'require', 'verify-full'))
);
--> statement-breakpoint
CREATE TABLE "dashboard_items" (
	"id" uuid PRIMARY KEY,
	"dashboard_id" uuid NOT NULL,
	"saved_query_id" uuid,
	"title" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dashboards" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"description" text,
	"scope" text DEFAULT 'personal' NOT NULL,
	"refresh_minutes" integer,
	"owner_id" uuid,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "dashboards_scope_check" CHECK ("scope" IN ('personal', 'global'))
);
--> statement-breakpoint
CREATE TABLE "fdw_builds" (
	"id" uuid PRIMARY KEY,
	"action" text NOT NULL,
	"connection_id" uuid,
	"connection_name" text NOT NULL,
	"hash" text,
	"settings_at" timestamp(3) with time zone,
	"table_count" integer,
	"created_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "fdw_builds_action_check" CHECK ("action" IN ('build', 'drop'))
);
--> statement-breakpoint
CREATE TABLE "saved_queries" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"description" text,
	"sql" text NOT NULL,
	"scope" text DEFAULT 'personal' NOT NULL,
	"fdw" boolean DEFAULT false NOT NULL,
	"connection_id" uuid,
	"display" text DEFAULT 'table' NOT NULL,
	"chart_kind" text,
	"owner_id" uuid,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "saved_queries_scope_check" CHECK ("scope" IN ('personal', 'global')),
	CONSTRAINT "saved_queries_display_check" CHECK ("display" IN ('table', 'chart', 'number')),
	CONSTRAINT "saved_queries_chart_kind_check" CHECK ("chart_kind" IN ('bar', 'line', 'area', 'pie')),
	CONSTRAINT "saved_queries_fdw_no_connection" CHECK (NOT fdw OR connection_id IS NULL)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY,
	"token" text NOT NULL CONSTRAINT "sessions_token_key" UNIQUE,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp(3) with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY,
	"catalog_refresh_minutes" integer DEFAULT 15 NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "settings_one_row" CHECK (id = 1)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL CONSTRAINT "users_email_key" UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"role" text DEFAULT 'viewer' NOT NULL,
	"theme" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	CONSTRAINT "users_role_check" CHECK ("role" IN ('admin', 'editor', 'viewer')),
	CONSTRAINT "users_theme_check" CHECK ("theme" IN ('system', 'light', 'dark'))
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp(3) with time zone NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" ("user_id");--> statement-breakpoint
CREATE INDEX "dashboard_items_dashboard_id_idx" ON "dashboard_items" ("dashboard_id");--> statement-breakpoint
CREATE INDEX "dashboard_items_saved_query_id_idx" ON "dashboard_items" ("saved_query_id");--> statement-breakpoint
CREATE INDEX "dashboards_owner_id_idx" ON "dashboards" ("owner_id");--> statement-breakpoint
CREATE INDEX "fdw_builds_connection_name_created_at_idx" ON "fdw_builds" ("connection_name","created_at");--> statement-breakpoint
CREATE INDEX "fdw_builds_connection_id_idx" ON "fdw_builds" ("connection_id");--> statement-breakpoint
CREATE INDEX "saved_queries_owner_id_idx" ON "saved_queries" ("owner_id");--> statement-breakpoint
CREATE INDEX "saved_queries_connection_id_idx" ON "saved_queries" ("connection_id");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" ("user_id");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" ("identifier");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "dashboard_items" ADD CONSTRAINT "dashboard_items_dashboard_id_fkey" FOREIGN KEY ("dashboard_id") REFERENCES "dashboards"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "dashboard_items" ADD CONSTRAINT "dashboard_items_saved_query_id_fkey" FOREIGN KEY ("saved_query_id") REFERENCES "saved_queries"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "fdw_builds" ADD CONSTRAINT "fdw_builds_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;