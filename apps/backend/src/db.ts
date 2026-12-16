import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { readEnv } from "./env";
import { relations } from "./schema";

// The pool of connections to pg_select1's own database, for the process's lifetime.
const pool = new Pool({ connectionString: readEnv().DATABASE_URL });
// An idle client whose server went away, as when Postgres restarts; the pool drops it and the
// next query opens another. Unheard, the error would end the process.
pool.on("error", () => undefined);

/**
 * Drizzle on pg_select1's own database, with the tables and relations of `schema.ts`.
 *
 * Never use it for target databases: those go through `pg` in `targets.ts`.
 */
export const db = drizzle({ client: pool, relations });

/**
 * Answers the row an insert's `returning()` gives back, for an insert of one row.
 *
 * @throws {Error} when there's none, which only an insert that skips conflicts would answer.
 */
export function insertedRow<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("The insert answered no row");
  return row;
}
