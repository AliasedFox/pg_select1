import type { CatalogTable } from "@pg_select1/shared";
import { lt } from "drizzle-orm";
import { Client, escapeIdentifier as q, escapeLiteral, Pool, type PoolClient } from "pg";

import { queryRolePassword, scramVerifier } from "./crypto";
import { db } from "./db";
import { readEnv } from "./env";
import { fdwBuilds } from "./schema";
import type { PooledTarget } from "./targets";

// fdw queries run in a database of their own on pg_select1's server, which holds only the foreign
// tables, so pg_select1's database has none of them.
const FDW_DATABASE = "pg_select1_fdw";

// What fdw queries run as: a login of its own, which can read the foreign tables but never the
// foreign servers, whose user mappings hold the targets' passwords.
const QUERY_ROLE = "select1_query";

// The type of a column whose own type the fdw database doesn't have, like a target's enum: a
// domain over `text`, so its values read as text, and postgres_fdw, which only sends filters on
// built-in types to a target, filters on it in the fdw database instead.
const STAND_IN = "public.fdw_text";

// How long `fdw_builds` keeps a row.
const LOG_DAYS = 90;

/** How long an fdw query may take before Postgres cancels it, there and on the targets. */
export const FDW_STATEMENT_TIMEOUT_MS = 30_000;

/** A connection to query with fdw: its pool's settings, and where pg_select1's database server reaches it. */
export interface FdwTarget extends PooledTarget {
  fdwAddress: { host: string; port: number };
}

/** Whether fdw queries work, and what's missing if not. */
export type FdwStatus = { ok: true } | { ok: false; error: string };

// pg_select1's database server, at `database`, as `select1` or as the query role.
function urlOf(database: string, asQueryRole = false): string {
  const url = new URL(readEnv().DATABASE_URL);
  url.pathname = `/${database}`;
  if (asQueryRole) {
    url.username = QUERY_ROLE;
    url.password = queryRolePassword();
  }
  return url.toString();
}

function poolOf(url: string): Pool {
  const pool = new Pool({
    connectionString: url,
    max: 3,
    idleTimeoutMillis: 60_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    application_name: "pg_select1",
  });
  pool.on("error", () => undefined);
  return pool;
}

let ownerPool: Pool | undefined;
let queryPool: Pool | undefined;
const owner = () => (ownerPool ??= poolOf(urlOf(FDW_DATABASE)));
const queryRole = () => (queryPool ??= poolOf(urlOf(FDW_DATABASE, true)));

async function withClient<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await work(client);
  } finally {
    client.release();
  }
}

// Runs `work` in one transaction on the fdw database as `select1`.
async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  return withClient(owner(), async (client) => {
    await client.query("BEGIN");
    try {
      const answer = await work(client);
      await client.query("COMMIT");
      return answer;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// What whatever makes pg_select1's database makes beside it, as `compose.yaml` does, when it
// isn't there.
const MISSING = `${FDW_DATABASE} isn't set up: create it beside pg_select1's database, owned by its role, with CREATE EXTENSION postgres_fdw in it`;

// Each step of setting up the fdw database, saying what's missing when one fails.
async function check(): Promise<FdwStatus> {
  const main = new Client({ connectionString: readEnv().DATABASE_URL });
  await main.connect();
  try {
    const exists = await main.query("SELECT FROM pg_catalog.pg_database WHERE datname = $1", [
      FDW_DATABASE,
    ]);
    if (exists.rowCount === 0) return { ok: false, error: MISSING };
    // Set on every start, so it follows PG_SELECT1_SECRET_KEY. Only a superuser may name
    // SUPERUSER and the like in ALTER ROLE, and a new role has none of them.
    const role = await main.query("SELECT FROM pg_catalog.pg_roles WHERE rolname = $1", [
      QUERY_ROLE,
    ]);
    const verb = role.rowCount === 0 ? "CREATE" : "ALTER";
    try {
      await main.query(
        `${verb} ROLE ${QUERY_ROLE} WITH LOGIN PASSWORD ${escapeLiteral(scramVerifier(queryRolePassword()))}`,
      );
    } catch (error) {
      return {
        ok: false,
        error: `pg_select1 can't ${verb.toLowerCase()} the ${QUERY_ROLE} role (${messageOf(error)}): give its role CREATEROLE`,
      };
    }
  } finally {
    await main.end();
  }

  const extension = await withClient(owner(), async (client) => {
    const installed = await client.query(
      "SELECT FROM pg_catalog.pg_extension WHERE extname = 'postgres_fdw'",
    );
    if (installed.rowCount === 0) return false;
    const domain = await client.query<{ found: boolean }>(
      "SELECT to_regtype($1) IS NOT NULL AS found",
      [STAND_IN],
    );
    if (!domain.rows[0]?.found) await client.query(`CREATE DOMAIN ${STAND_IN} AS text`);
    return true;
  });
  if (!extension) return { ok: false, error: MISSING };

  try {
    await withClient(queryRole(), (client) => client.query("SELECT 1"));
  } catch (error) {
    return {
      ok: false,
      error: `${QUERY_ROLE} can't log in to ${FDW_DATABASE}: ${messageOf(error)}`,
    };
  }
  return { ok: true };
}

// The last check. One that failed is done again a minute later, so installing what's missing
// needs no restart.
let status: { answer: Promise<FdwStatus>; at: number } | undefined;

/**
 * Answers whether fdw queries work, setting them up the first time it's asked: it checks that the
 * `pg_select1_fdw` database and postgres_fdw in it are there, which whatever makes pg_select1's
 * database makes too, creates the `select1_query` role or sets its password, and logs in as it. A failed check is done again when asked a
 * minute or more later. Never throws: what went wrong is the answer.
 */
export async function checkFdw(): Promise<FdwStatus> {
  const last = status;
  if (last && (Date.now() - last.at < 60_000 || (await last.answer).ok)) return last.answer;
  const answer = check().catch((error: unknown): FdwStatus => ({
    ok: false,
    error: messageOf(error),
  }));
  status = { answer, at: Date.now() };
  return answer;
}

// Waits for, then holds until the transaction ends, the one lock on a connection's objects in the
// fdw database, so a build and a drop of them never overlap, also across processes.
async function lockConnection(client: PoolClient, name: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`fdw ${name}`]);
}

// Drops a connection's foreign server, with its user mapping and foreign tables, and its schemas,
// answering whether it had a server to drop.
async function dropServer(client: PoolClient, name: string): Promise<boolean> {
  const server = await client.query("SELECT FROM pg_catalog.pg_foreign_server WHERE srvname = $1", [
    name,
  ]);
  await client.query(`DROP SERVER IF EXISTS ${q(name)} CASCADE`);
  const { rows } = await client.query<{ schema: string }>(
    "SELECT nspname AS schema FROM pg_catalog.pg_namespace WHERE starts_with(nspname, $1)",
    [`${name}__`],
  );
  for (const { schema } of rows) await client.query(`DROP SCHEMA ${q(schema)} CASCADE`);
  return server.rowCount !== 0;
}

/**
 * Makes sure the fdw database has a connection's foreign server and its tables as `tables` lists
 * them, `<connection>__<schema>.<table>` each. They're built again unless the connection's latest
 * row in `fdw_builds` is a build from the same catalog `hash` and settings, and its server is
 * there. A build adds a row, after it's committed: the two are in different databases, so a build
 * whose row didn't make it is done again by the next query. A column of a type the fdw database
 * doesn't have reads as text.
 *
 * @throws as `pg` does when building fails.
 */
export async function ensureForeignTables(
  target: FdwTarget,
  password: string,
  tables: readonly CatalogTable[],
  hash: string,
): Promise<void> {
  const built = await inTransaction(async (client) => {
    await lockConnection(client, target.name);
    const latest = await db.query.fdwBuilds.findFirst({
      columns: { action: true, connectionId: true, hash: true, settingsAt: true },
      where: { connectionName: target.name },
      orderBy: { createdAt: "desc" },
    });
    const existing = await client.query(
      "SELECT FROM pg_catalog.pg_foreign_server WHERE srvname = $1",
      [target.name],
    );
    if (
      latest?.action === "build" &&
      latest.connectionId === target.id &&
      latest.hash === hash &&
      latest.settingsAt?.getTime() === target.updatedAt.getTime() &&
      existing.rowCount !== 0
    ) {
      return false;
    }

    const types = [...new Set(tables.flatMap((t) => t.columns.map((c) => c.type)))];
    const known = await client.query<{ type: string }>(
      "SELECT t AS type FROM unnest($1::text[]) AS t WHERE to_regtype(t) IS NOT NULL",
      [types],
    );
    const here = new Set(known.rows.map((r) => r.type));

    await dropServer(client, target.name);
    const server = q(target.name);
    const options: [string, string][] = [
      ["host", target.fdwAddress.host],
      ["port", String(target.fdwAddress.port)],
      ["dbname", target.target.database],
      ["sslmode", target.target.sslMode],
      ["application_name", "pg_select1"],
      ["connect_timeout", "10"],
      ["fetch_size", "1000"],
      ["updatable", "false"],
      ["truncatable", "false"],
    ];
    // The certificate is checked against the system's CAs, as the API does.
    if (target.target.sslMode === "verify-full") options.push(["sslrootcert", "system"]);
    await client.query(
      `CREATE SERVER ${server} FOREIGN DATA WRAPPER postgres_fdw
         OPTIONS (${options.map(([key, value]) => `${key} ${escapeLiteral(value)}`).join(", ")})`,
    );
    // On its own, so the statement with the password is in the server's log only if it fails.
    await client.query(
      `CREATE USER MAPPING FOR ${QUERY_ROLE} SERVER ${server}
         OPTIONS (user ${escapeLiteral(target.target.username)}, password ${escapeLiteral(password)})`,
    );

    const schemas = [...new Set(tables.map((t) => `${target.name}__${t.schema}`))];
    const statements = [
      ...schemas.flatMap((s) => [
        `CREATE SCHEMA ${q(s)}`,
        `GRANT USAGE ON SCHEMA ${q(s)} TO ${QUERY_ROLE}`,
      ]),
      ...tables.map((t) => {
        const columns = t.columns.map(
          (c) => `${q(c.name)} ${here.has(c.type) ? c.type : STAND_IN}`,
        );
        return `CREATE FOREIGN TABLE ${q(`${target.name}__${t.schema}`)}.${q(t.name)} (${columns.join(", ")})
          SERVER ${server} OPTIONS (schema_name ${escapeLiteral(t.schema)}, table_name ${escapeLiteral(t.name)})`;
      }),
      ...schemas.map((s) => `GRANT SELECT ON ALL TABLES IN SCHEMA ${q(s)} TO ${QUERY_ROLE}`),
    ];
    // Every table in one round trip, which matters for a target with thousands.
    await client.query(statements.join(";\n"));
    return true;
  });
  if (!built) return;
  await db.insert(fdwBuilds).values({
    action: "build",
    connectionId: target.id,
    connectionName: target.name,
    hash,
    settingsAt: target.updatedAt,
    tableCount: tables.length,
  });
  const cutoff = new Date(Date.now() - LOG_DAYS * 24 * 60 * 60 * 1000);
  await db.delete(fdwBuilds).where(lt(fdwBuilds.createdAt, cutoff));
}

/**
 * Drops what the fdw database has for the connection called `name`, with the user mapping that
 * holds its password, as when it's renamed or deleted, and adds a row to `fdw_builds` when there
 * was something to drop. Does nothing where fdw queries are off.
 *
 * @param connectionId the connection's id, for its row, unless it's been deleted.
 */
export async function dropForeignTables(name: string, connectionId?: string): Promise<void> {
  if (!(await checkFdw()).ok) return;
  // After a build of them that's under way, which would otherwise commit them after this.
  const dropped = await inTransaction(async (client) => {
    await lockConnection(client, name);
    return dropServer(client, name);
  });
  if (dropped) {
    await db.insert(fdwBuilds).values({
      action: "drop",
      connectionId: connectionId ?? null,
      connectionName: name,
    });
  }
}

/**
 * Drops the foreign tables, with their user mapping and its password, of every foreign server
 * the fdw database has but `keep` doesn't name, as left by a connection deleted, renamed or hidden
 * while it was being built, or by a drop that failed.
 *
 * @throws as `pg` does when listing or dropping fails.
 */
export async function dropForeignTablesExcept(keep: readonly string[]): Promise<void> {
  const { rows } = await withClient(owner(), (client) =>
    client.query<{ name: string }>(
      "SELECT srvname AS name FROM pg_catalog.pg_foreign_server WHERE srvname <> ALL($1::text[])",
      [[...keep]],
    ),
  );
  for (const { name } of rows) await dropForeignTables(name);
}

/**
 * Runs `work` on the fdw database as `select1_query`, in a `READ ONLY` transaction with
 * {@link FDW_STATEMENT_TIMEOUT_MS}, rolled back after.
 *
 * @throws as `pg` does when a statement fails.
 */
export async function withQueryRole<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  return withClient(queryRole(), async (client) => {
    await client.query("BEGIN READ ONLY");
    try {
      await client.query(`SET LOCAL statement_timeout = ${FDW_STATEMENT_TIMEOUT_MS}`);
      return await work(client);
    } finally {
      await client.query("ROLLBACK");
    }
  });
}
