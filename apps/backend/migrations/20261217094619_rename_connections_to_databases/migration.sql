ALTER TABLE "connections" RENAME TO "databases";--> statement-breakpoint
ALTER TABLE "databases" RENAME COLUMN "database" TO "dbname";--> statement-breakpoint
ALTER TABLE "fdw_builds" RENAME COLUMN "connection_id" TO "database_id";--> statement-breakpoint
ALTER TABLE "fdw_builds" RENAME COLUMN "connection_name" TO "database_name";--> statement-breakpoint
ALTER TABLE "saved_queries" RENAME COLUMN "connection_id" TO "database_id";--> statement-breakpoint
ALTER TABLE "databases" RENAME CONSTRAINT "connections_ssl_mode_check" TO "databases_ssl_mode_check";--> statement-breakpoint
ALTER TABLE "saved_queries" RENAME CONSTRAINT "saved_queries_fdw_no_connection" TO "saved_queries_fdw_no_database";--> statement-breakpoint
ALTER INDEX "fdw_builds_connection_name_created_at_idx" RENAME TO "fdw_builds_database_name_created_at_idx";--> statement-breakpoint
ALTER INDEX "fdw_builds_connection_id_idx" RENAME TO "fdw_builds_database_id_idx";--> statement-breakpoint
ALTER INDEX "saved_queries_connection_id_idx" RENAME TO "saved_queries_database_id_idx";--> statement-breakpoint
ALTER TABLE "fdw_builds" RENAME CONSTRAINT "fdw_builds_connection_id_fkey" TO "fdw_builds_database_id_fkey";--> statement-breakpoint
ALTER TABLE "saved_queries" RENAME CONSTRAINT "saved_queries_connection_id_fkey" TO "saved_queries_database_id_fkey";--> statement-breakpoint
ALTER TABLE "databases" RENAME CONSTRAINT "connections_name_key" TO "databases_name_key";--> statement-breakpoint
-- Postgres named the primary key after the table, and keeps the name when the table is renamed.
ALTER TABLE "databases" RENAME CONSTRAINT "connections_pkey" TO "databases_pkey";--> statement-breakpoint
ALTER TABLE "saved_queries" DROP CONSTRAINT "saved_queries_fdw_no_database", ADD CONSTRAINT "saved_queries_fdw_no_database" CHECK (NOT fdw OR database_id IS NULL);