import type { QueryResult } from "@pg_select1/shared";
import { DatabaseError } from "pg";

import type { SessionUser } from "../../auth";
import { HttpError } from "../../endpoint";
import {
  checkFdw,
  dropForeignTablesExcept,
  ensureForeignTables,
  FDW_STATEMENT_TIMEOUT_MS,
  withQueryRole,
} from "../../fdw";
import { listVisibleTargets } from "../connection/service";
import { catalogFor } from "./catalog";
import { asHttpError, readPage } from "./service";

/**
 * Runs one SQL statement on every visible connection at once, through postgres_fdw, for `user`, and
 * answers as a query on one connection does. Hidden connections are left out, for admins too,
 * since every fdw query runs as one role, and anything the fdw database has for a connection that
 * isn't visible, or no longer exists, is dropped first. Each connection's tables are
 * `<connection>__<schema>.<table>`, built in the fdw database from its catalog the first time and
 * again once its tables, by the catalog's hash, or its settings change. Connections without a
 * password, which postgres_fdw needs, and those that can't be read are left out, so their tables
 * don't exist.
 *
 * @throws {HttpError} a 409 when fdw queries are off, saying what's missing, a 504 when it takes
 *   longer than {@link FDW_STATEMENT_TIMEOUT_MS}, a 502 when Postgres refuses it, and a 400 for SQL
 *   of several statements.
 */
export async function runFdwQuery(
  sql: string,
  user: SessionUser,
  offset = 0,
): Promise<QueryResult> {
  const status = await checkFdw();
  if (!status.ok) throw new HttpError(409, `fdw queries are off: ${status.error}`);

  const connections = await listVisibleTargets();
  await dropForeignTablesExcept(connections.map((c) => c.name));
  for (const connection of connections) {
    const { password } = connection.target;
    if (password === undefined) continue;
    try {
      const catalog = await catalogFor(connection);
      // Not a target's own foreign tables: reading them would take a second hop, with a user
      // mapping only that target has, and a connection to the fdw database would otherwise
      // declare its foreign tables again, nested in its schemas, each time.
      const tables = catalog.tables.filter((t) => t.kind !== "foreign table");
      // Built again only when its tables, by the catalog's hash, or its settings have changed.
      await ensureForeignTables(connection, password, tables, catalog.hash);
    } catch {
      // Left out: a query that uses its tables says they don't exist.
    }
  }

  try {
    return await withQueryRole((client) => readPage(client, sql, offset));
  } catch (error) {
    // 57014 is query_canceled, which the statement timeout raises.
    if (error instanceof DatabaseError && error.code === "57014") {
      throw new HttpError(
        504,
        `The databases didn't answer within ${FDW_STATEMENT_TIMEOUT_MS / 1000} seconds`,
      );
    }
    throw asHttpError(error, user);
  }
}
