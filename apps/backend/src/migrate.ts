import { createHash } from "node:crypto";
import { resolve } from "node:path";

import { readMigrationFiles } from "drizzle-orm/migrator";
import { type MigrationMeta, readMigrationsFromRecord } from "drizzle-orm/migrator.utils";
import { drizzle } from "drizzle-orm/node-postgres";
import { getTableConfig, migrate } from "drizzle-orm/pg-core";
import { Pool, type PoolClient } from "pg";

import { readDatabaseUrl } from "./env";
import { tables as schemaTables } from "./schema";

/** Each migration's SQL by its folder's name, as a compiled executable carries them. */
export type EmbeddedMigrations = Record<string, string>;

const MIGRATIONS_DIR = resolve(import.meta.dir, "../migrations");

// Held while migrating, so that of several processes starting at once one migrates and the
// others wait for it, then find nothing to do. Any number, the same in every version.
const LOCK_ID = 5_440_001;

// The contract Prisma's last migration left, before pg_select1 moved to Drizzle.
const LAST_PRISMA_CONTRACT = "d99cfff486217d7bf81a6cf231ba09f535d9c4d899ae3d99fdda64681216422d";

/**
 * Brings pg_select1's own database up to date: applies the migrations it doesn't have yet, in
 * one transaction, and first takes over a database Prisma migrated, as every install was before
 * the move to Drizzle.
 *
 * It needs only `DATABASE_URL`, not pg_select1's other settings, and opens its own pool for it,
 * closed once it's done.
 *
 * @param embedded the migrations, when they're embedded in a compiled executable; otherwise
 *   they're read from `migrations/` next to this source.
 * @throws {Error} when a migration fails, which leaves the database as it was, or when Prisma
 *   migrated it to another schema than its last.
 */
export async function migrateDatabase(
  embedded?: EmbeddedMigrations,
  databaseUrl: string = readDatabaseUrl(),
): Promise<void> {
  const migrations = readMigrations(embedded);
  // One connection holds the lock while the migrator runs on the other.
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  pool.on("error", () => undefined);
  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
      await adoptPrismaDatabase(client, migrations);
      // The migrator reads only the table's name from its config here, not the folder: it's
      // given the migrations, which may be embedded.
      await migrate(migrations, drizzle({ client: pool }), { migrationsFolder: MIGRATIONS_DIR });
    } finally {
      // Closing the lock's connection releases the lock, whatever state it's in.
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}

// The migrations, as drizzle-orm's migrator reads them from their folder: an embedded one is
// hashed the same way, so the database records the same hash whichever way it was applied.
function readMigrations(embedded?: EmbeddedMigrations): MigrationMeta[] {
  if (!embedded) return readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
  return readMigrationsFromRecord(embedded).map((migration) => ({
    ...migration,
    hash: createHash("sha256")
      .update(embedded[migration.name] ?? "")
      .digest("hex"),
  }));
}

// Takes over a database Prisma migrated, in one transaction: gives its indexes and checks the
// names the first migration does, without the hash Prisma adds to them, drops Prisma's
// bookkeeping, and records the first migration as applied, since the tables it makes are there.
// Delete this once every install has started a version with it.
async function adoptPrismaDatabase(
  client: PoolClient,
  migrations: readonly MigrationMeta[],
): Promise<void> {
  const marker = await client.query<{ prisma: string | null }>(
    "SELECT to_regclass('prisma_contract.marker')::text AS prisma",
  );
  if (!marker.rows[0]?.prisma) return;
  const [baseline] = migrations;
  if (!baseline) throw new Error("There are no migrations to take over Prisma's database with");

  const contract = await client.query<{ core_hash: string }>(
    "SELECT core_hash FROM prisma_contract.marker WHERE space = 'app'",
  );
  const hash = contract.rows[0]?.core_hash;
  if (hash !== LAST_PRISMA_CONTRACT) {
    throw new Error(
      `Prisma migrated pg_select1's database to contract ${hash ?? "(none)"}, not its last one: ` +
        "start the last version of pg_select1 on Prisma first, then this one",
    );
  }

  const tables = Object.values(schemaTables).map((table) => getTableConfig(table));
  const indexes = new Set(tables.flatMap((t) => t.indexes.map((i) => i.config.name ?? "")));
  const checks = new Set(tables.flatMap((t) => t.checks.map((c) => c.name)));

  await client.query("BEGIN");
  try {
    const found = await client.query<{ table: string; name: string; kind: "index" | "check" }>(`
      SELECT t.relname AS table, i.relname AS name, 'index' AS kind
        FROM pg_index x
        JOIN pg_class i ON i.oid = x.indexrelid
        JOIN pg_class t ON t.oid = x.indrelid
        WHERE t.relnamespace = 'public'::regnamespace
      UNION ALL
      SELECT t.relname, c.conname, 'check'
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE c.contype = 'c' AND t.relnamespace = 'public'::regnamespace
    `);
    for (const { table, name, kind } of found.rows) {
      const plain = name.replace(/_[0-9a-f]{8}$/, "");
      if (plain === name) continue;
      if (kind === "index" && indexes.has(plain)) {
        await client.query(`ALTER INDEX public.${quote(name)} RENAME TO ${quote(plain)}`);
      } else if (kind === "check" && checks.has(plain)) {
        await client.query(
          `ALTER TABLE public.${quote(table)} RENAME CONSTRAINT ${quote(name)} TO ${quote(plain)}`,
        );
      }
    }
    await client.query("DROP SCHEMA prisma_contract CASCADE");
    // The table drizzle-orm's migrator makes, as it makes it, so it finds the first migration in it.
    await client.query("CREATE SCHEMA IF NOT EXISTS drizzle");
    await client.query(`
      CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint,
        name text,
        applied_at timestamp with time zone DEFAULT now()
      )
    `);
    await client.query(
      `INSERT INTO drizzle.__drizzle_migrations (hash, created_at, name)
        SELECT $1, $2, $3
        WHERE NOT EXISTS (SELECT FROM drizzle.__drizzle_migrations WHERE name = $3)`,
      [baseline.hash, baseline.folderMillis, baseline.name],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

function quote(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}
