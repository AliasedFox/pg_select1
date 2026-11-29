import type { CatalogTable, FdwOverview, QueryResult } from "@pg_select1/shared";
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
import {
  listExplorableConnections,
  listVisibleConnectionIds,
  listVisibleTargets,
} from "../connection/service";
import { catalogFor } from "./catalog";
import { asHttpError, readPage } from "./service";

// The tables of a connection's catalog that get a foreign table: not a target's own foreign
// tables, since reading them would take a second hop, with a user mapping only that target has,
// and a connection to the fdw database would otherwise declare its foreign tables again, nested
// in its schemas, each time.
function foreignTablesOf(tables: readonly CatalogTable[]): CatalogTable[] {
  return tables.filter((t) => t.kind !== "foreign table");
}

type Available = Extract<FdwOverview, { available: true }>;

/**
 * Answers whether fdw queries work, and if so, which of the connections `user` can explore they
 * read, each with the tables {@link runFdwQuery} gives it, and which they leave out, with why:
 * hidden ones, which only admins see, those without a password, those whose password can't be
 * decrypted and those whose database can't be read. A connection whose catalog the API hasn't
 * read yet is read now, as an fdw query would.
 */
export async function describeFdw(user: SessionUser): Promise<FdwOverview> {
  const status = await checkFdw();
  if (!status.ok) return { available: false, reason: status.error };

  const [explorable, visible, targets] = await Promise.all([
    listExplorableConnections(user),
    listVisibleConnectionIds(),
    listVisibleTargets(),
  ]);
  type Described = Available["databases"][number] | Available["leftOut"][number];
  const described = await Promise.all(
    explorable.map(async ({ id, name }): Promise<Described> => {
      if (!visible.has(id)) {
        return {
          id,
          name,
          reason: "It's hidden, and only visible databases are queried together.",
        };
      }
      const connection = targets.find((t) => t.id === id);
      if (!connection) {
        return {
          id,
          name,
          reason: "Its password can't be decrypted, since PG_SELECT1_SECRET_KEY has changed.",
        };
      }
      if (connection.target.password === undefined) {
        return { id, name, reason: "It has no password, which postgres_fdw needs." };
      }
      try {
        return { id, name, tables: foreignTablesOf((await catalogFor(connection)).tables) };
      } catch {
        return { id, name, reason: "Its database can't be read." };
      }
    }),
  );
  return {
    available: true,
    databases: described.flatMap((d) => ("tables" in d ? [d] : [])),
    leftOut: described.flatMap((d) => ("reason" in d ? [d] : [])),
  };
}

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
      const tables = foreignTablesOf(catalog.tables);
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
