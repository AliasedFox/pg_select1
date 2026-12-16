import { createHash } from "node:crypto";

import {
  type CatalogTable,
  type ResultColumn,
  TABLE_PAGE_SIZE,
  type TargetCatalog,
  type TargetFunction,
  type TargetSchemaList,
  type TargetTableList,
  type TargetTablePage,
} from "@pg_select1/shared";

import type { SessionUser } from "../../auth";
import type { Job } from "../../job";
import { cronEvery, scheduleJob } from "../../jobs";
import type { PooledTarget } from "../../targets";
import { explorableTarget, listTargets } from "../connection/service";
import { readSettings } from "../settings/service";
import { asHttpError, readOnly, readTableList, readTarget, relkinds } from "./service";

/**
 * A connection's tables with their columns, and its functions, as last read from its database,
 * with when the connection's settings last changed as of that read, since a read from before then
 * may be another database's. `hash` is a SHA-256 of its tables, their kinds and columns, which
 * is the same from one read to the next until one of them changes.
 */
export interface Catalog {
  tables: CatalogTable[];
  functions: TargetFunction[];
  version: string;
  hash: string;
}

// Every connection's catalog, by its id, in the API's memory: it's one process, and a restart
// reads them all again. Only the job fills it.
const catalogs = new Map<string, Catalog>();

// Reads what a connection's database has: the tables and functions the explorer lists, and
// every one of those tables' columns, in one query, put with their table by schema and name.
async function readCatalog(connection: PooledTarget): Promise<Catalog> {
  return readOnly(connection, async (client) => {
    const { tables, functions } = await readTableList(client);
    const { rows } = await client.query<{ schema: string; table: string } & ResultColumn>(
      `SELECT n.nspname AS schema, c.relname AS "table", a.attname AS name,
              pg_catalog.format_type(a.atttypid, a.atttypmod) AS type
         FROM pg_catalog.pg_attribute a
         JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind::text = ANY($1)
          AND NOT c.relispartition
          AND n.nspname !~ '^pg_'
          AND n.nspname <> 'information_schema'
          AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY n.nspname, c.relname, a.attnum`,
      [relkinds],
    );
    // A table's key can't be another's: neither a schema's name nor a table's holds a NUL.
    const columns = new Map<string, ResultColumn[]>();
    for (const { schema, table, name, type } of rows) {
      const key = `${schema}\0${table}`;
      let list = columns.get(key);
      if (!list) columns.set(key, (list = []));
      list.push({ name, type });
    }
    const withColumns = tables.map((t) => ({
      ...t,
      columns: columns.get(`${t.schema}\0${t.name}`) ?? [],
    }));
    return {
      tables: withColumns,
      functions,
      version: connection.updatedAt.toISOString(),
      hash: createHash("sha256").update(JSON.stringify(withColumns)).digest("hex"),
    };
  });
}

/**
 * Reads every connection's catalog again, all at once since each is another database, and keeps
 * them in memory, forgetting those of connections that are gone. A database that can't be read
 * keeps the catalog read last, unless its connection has changed since, so completion goes on
 * working while it's down for a moment.
 */
export async function refreshCatalogs(): Promise<void> {
  const connections = await listTargets();
  const ids = new Set(connections.map((c) => c.id));
  for (const id of catalogs.keys()) if (!ids.has(id)) catalogs.delete(id);

  await Promise.all(
    connections.map(async (connection) => {
      try {
        catalogs.set(connection.id, await readCatalog(connection));
      } catch {
        // Not logged: an unreachable database would say so on every read, and the explorer
        // says why to whoever opens it.
        if (catalogs.get(connection.id)?.version !== connection.updatedAt.toISOString()) {
          catalogs.delete(connection.id);
        }
      }
    }),
  );
}

/**
 * Answers the tables and functions in a connection's database, as {@link readTableList} lists
 * them, read from it now.
 *
 * @throws {HttpError} a 404 when `user` can't explore the connection, and as {@link readTarget}.
 */
export async function listTables(
  connectionId: string,
  user: SessionUser,
): Promise<TargetTableList> {
  const connection = await explorableTarget(connectionId, user);
  return readTarget(connection, user, readTableList);
}

/**
 * Answers a connection's tables, each with its columns, and its functions, as the job last read
 * them. A connection added or changed since the job last read it has none yet: it reads them
 * on its next run, as often as the settings say, and the editor completes keywords meanwhile.
 *
 * @throws {HttpError} a 404 when `user` can't explore the connection.
 */
export async function catalogOf(connectionId: string, user: SessionUser): Promise<TargetCatalog> {
  const connection = await explorableTarget(connectionId, user);
  const catalog = catalogs.get(connection.id);
  if (catalog?.version !== connection.updatedAt.toISOString()) return { tables: [], functions: [] };
  return { tables: catalog.tables, functions: catalog.functions };
}

/**
 * Answers a connection's catalog as the job last read it, or reads it now when there's none from
 * its settings as they are, as for one added since the job last ran, and keeps it.
 *
 * @throws {ConnectError} when its database can't be reached, and as `pg` does when reading fails.
 */
export async function catalogFor(connection: PooledTarget): Promise<Catalog> {
  const kept = catalogs.get(connection.id);
  if (kept?.version === connection.updatedAt.toISOString()) return kept;
  const catalog = await readCatalog(connection);
  catalogs.set(connection.id, catalog);
  return catalog;
}

// A connection's catalog, as `catalogFor` answers it, for `user`, saying what went wrong in words.
async function catalogForUser(connectionId: string, user: SessionUser): Promise<Catalog> {
  const connection = await explorableTarget(connectionId, user);
  try {
    return await catalogFor(connection);
  } catch (error) {
    throw asHttpError(error, user);
  }
}

/**
 * Answers the schemas of a connection's catalog, by name, each with how many of its tables,
 * views and the like are in it: a short answer however many tables there are. It's read from
 * the catalog in memory, as {@link catalogFor} answers it, so a schema with no tables isn't
 * there, and one made since the job last read the database isn't either.
 *
 * @throws {HttpError} a 404 when `user` can't explore the connection, and, when the catalog has to
 *   be read now, as {@link readTarget}.
 */
export async function listSchemas(
  connectionId: string,
  user: SessionUser,
): Promise<TargetSchemaList> {
  const { tables } = await catalogForUser(connectionId, user);
  // Its tables come by schema, so a schema's count follows the last one's.
  const schemas: TargetSchemaList["schemas"] = [];
  for (const { schema } of tables) {
    const last = schemas.at(-1);
    if (last?.name === schema) last.tables += 1;
    else schemas.push({ name: schema, tables: 1 });
  }
  return { schemas };
}

/**
 * Answers a page of the tables, views and the like in a connection's catalog, by schema then
 * name: those from position `from` to before `to`, counting from 0, of the ones whose name holds
 * `search`, ignoring case, or of all of them without it. The search is a plain substring, with no
 * wildcards: `bill` finds `accounting_billing`. A page is at most {@link TABLE_PAGE_SIZE} tables,
 * whatever `to` says. It's read from the catalog in memory, as {@link catalogFor} answers it, so
 * it doesn't ask the database each time, and a table made since the job last read it isn't there.
 *
 * @throws {HttpError} a 404 when `user` can't explore the connection, and, when the catalog has to
 *   be read now, as {@link readTarget}.
 */
export async function findTables(
  connectionId: string,
  user: SessionUser,
  { search, from = 0, to }: { search?: string; from?: number; to?: number } = {},
): Promise<TargetTablePage> {
  const { tables } = await catalogForUser(connectionId, user);
  const needle = search?.trim().toLowerCase();
  const matching = needle ? tables.filter((t) => t.name.toLowerCase().includes(needle)) : tables;
  const end = Math.min(to ?? from + TABLE_PAGE_SIZE, from + TABLE_PAGE_SIZE);
  const page = matching
    .slice(from, Math.max(end, from))
    .map(({ schema, name, kind }) => ({ schema, name, kind }));
  return { tables: page, total: matching.length, fetched: page.length };
}

const REFRESH_JOB = "explore-refresh-catalogs";

/**
 * Reads every connection's catalog into memory as the API starts, and as often as the settings
 * say, every 15 minutes unless an admin changes it.
 */
export const refreshCatalogsJob: Job = {
  name: REFRESH_JOB,
  schedule: async () => cronEvery((await readSettings()).catalogRefreshMinutes),
  runOnStart: true,
  // One refresh at a time, and one waiting at most: a second waiting would read the same.
  queue: { policy: "stately" },
  handler: refreshCatalogs,
};

/**
 * Reads every connection's catalog every `minutes` from now on, as when an admin changes how
 * often.
 *
 * @throws {Error} as {@link cronEvery}, for minutes a cron step can't keep to.
 */
export async function scheduleCatalogRefresh(minutes: number): Promise<void> {
  await scheduleJob(REFRESH_JOB, cronEvery(minutes));
}
