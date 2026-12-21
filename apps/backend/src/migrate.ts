import { createHash } from "node:crypto";
import { resolve } from "node:path";

import { readMigrationFiles } from "drizzle-orm/migrator";
import { type MigrationMeta, readMigrationsFromRecord } from "drizzle-orm/migrator.utils";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/pg-core";
import { Pool } from "pg";

import { readDatabaseUrl } from "./env";

/** Each migration's SQL by its folder's name, as a compiled executable carries them. */
export type EmbeddedMigrations = Record<string, string>;

const MIGRATIONS_DIR = resolve(import.meta.dir, "../migrations");

// Held while migrating, so that of several processes starting at once one migrates and the
// others wait for it, then find nothing to do. Any number, the same in every version.
const LOCK_ID = 5_440_001;

/**
 * Brings pg_select1's own database up to date: applies the migrations it doesn't have yet with
 * drizzle-orm's migrator, in one transaction, holding a lock so that only one process migrates.
 *
 * It needs only `DATABASE_URL`, not pg_select1's other settings, and opens its own pool for it,
 * closed once it's done.
 *
 * @param embedded the migrations, when they're embedded in a compiled executable; otherwise
 *   they're read from `migrations/` next to this source.
 * @throws {Error} when a migration fails, which leaves the database as it was.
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
      // The migrator `drizzle-orm/node-postgres/migrator` wraps, handed the migrations rather
      // than a folder, since they may be embedded. It reads only the table's name from its
      // config, and takes no lock of its own.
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
