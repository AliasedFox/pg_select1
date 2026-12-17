import type {
  Database,
  createDatabaseRequest,
  ExplorableDatabase,
  testDatabaseRequest,
  TestConnectionResult,
  updateDatabaseRequest,
} from "@pg_select1/shared";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import type { z } from "zod";

import type { SessionUser } from "../../auth";
import { decryptSecret, encryptSecret } from "../../crypto";
import { db, insertedRow } from "../../db";
import { HttpError } from "../../endpoint";
import { dropForeignTables, type FdwTarget } from "../../fdw";
import { databases } from "../../schema";
import { clientConfig, closeTarget, type PooledTarget, type Target } from "../../targets";

type DatabaseRow = typeof databases.$inferSelect;

// How long a test waits for a database to answer, connecting and then querying.
const TEST_TIMEOUT_MS = 10_000;

function toDatabase(row: DatabaseRow): Database {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: row.port,
    fdwHostOverride: row.fdwHostOverride,
    fdwPortOverride: row.fdwPortOverride,
    dbname: row.dbname,
    username: row.username,
    hasPassword: row.encryptedPassword !== null,
    sslMode: row.sslMode,
    visible: row.visible,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findDatabase(id: string): Promise<DatabaseRow> {
  const row = await db.query.databases.findFirst({ where: { id } });
  if (!row) throw new HttpError(404, "There's no such database");
  return row;
}

async function ensureNameIsFree(name: string, exceptId?: string): Promise<void> {
  const existing = await db.query.databases.findFirst({ columns: { id: true }, where: { name } });
  if (existing && existing.id !== exceptId) {
    throw new HttpError(409, `There's already a database called ${name}`);
  }
}

/**
 * Answers a database's target with its password decrypted, in the API's memory only.
 *
 * @throws {Error} when the password was encrypted under another `PG_SELECT1_SECRET_KEY`.
 */
function targetOf(row: DatabaseRow): Target {
  return {
    host: row.host,
    port: row.port,
    dbname: row.dbname,
    username: row.username,
    password: row.encryptedPassword === null ? undefined : decryptSecret(row.encryptedPassword),
    sslMode: row.sslMode,
  };
}

// A database's pool settings, with its password decrypted, and where pg_select1's database
// reaches it. Throws as {@link targetOf}.
function fdwTargetOf(row: DatabaseRow): FdwTarget {
  return {
    id: row.id,
    name: row.name,
    target: targetOf(row),
    updatedAt: row.updatedAt,
    fdwAddress: { host: row.fdwHostOverride ?? row.host, port: row.fdwPortOverride ?? row.port },
  };
}

/**
 * Says what went wrong connecting to a target, in words an admin can act on, never with the
 * password. Node reports a refused or unknown address by its code, and an address with both IPv4
 * and IPv6 as an AggregateError without a message; Postgres's own errors (a wrong password, no
 * such database) say enough as they are.
 */
export function describeConnectError(error: unknown, target: Target): string {
  const first = error instanceof AggregateError ? (error.errors[0] as unknown) : error;
  const code = first instanceof Error && "code" in first ? first.code : undefined;
  const address = `${target.host}:${target.port}`;
  if (code === "ECONNREFUSED") return `Nothing is accepting connections at ${address}`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `There's no host called ${target.host}`;
  if (code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ENETUNREACH") {
    return `${address} can't be reached from pg_select1's server`;
  }
  const message = first instanceof Error ? first.message : "";
  if (/timeout/i.test(message)) {
    return `${address} didn't answer within ${TEST_TIMEOUT_MS / 1000} seconds`;
  }
  if (message === "The server does not support SSL connections") {
    return `${message}: set SSL to disable`;
  }
  if (/self[- ]signed certificate|unable to verify|certificate/i.test(message)) {
    return `${message}. To skip checking the certificate, set SSL to require`;
  }
  return message || "Couldn't connect";
}

/**
 * Tries connecting to a target from the API, the way pg_select1 will to query it, and asks for
 * the server's version, all within ten seconds.
 *
 * A failure is part of the answer rather than an error: it says why, as Postgres or the network
 * put it, never with the password.
 */
export async function testTarget(target: Target): Promise<TestConnectionResult> {
  const client = new Client({
    ...clientConfig(target),
    connectionTimeoutMillis: TEST_TIMEOUT_MS,
    statement_timeout: TEST_TIMEOUT_MS,
    query_timeout: TEST_TIMEOUT_MS,
  });
  client.on("error", () => {
    // An error after the test has its answer, like the server going away, has no one to tell.
  });
  const started = performance.now();
  try {
    await client.connect();
    const { rows } = await client.query<{ version: string }>(
      "SELECT current_setting('server_version') AS version",
    );
    return {
      ok: true,
      serverVersion: rows[0]?.version ?? "unknown",
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (error) {
    return { ok: false, error: describeConnectError(error, target) };
  } finally {
    await client.end().catch(() => {
      // Closing a connection that never opened fails too, and the answer already says why.
    });
  }
}

/** Answers every database, by name, for an admin. */
export async function listDatabases(): Promise<Database[]> {
  const rows = await db.query.databases.findMany({ orderBy: { name: "asc" } });
  return rows.map(toDatabase);
}

/**
 * Adds a database, encrypting its password. It doesn't try connecting: a database can be
 * added before it's up, and {@link testTarget} is there to check.
 *
 * @throws {HttpError} a 409 when another database has the name.
 */
export async function createDatabase(
  input: z.output<typeof createDatabaseRequest>,
): Promise<Database> {
  await ensureNameIsFree(input.name);
  const { password, fdwHostOverride, fdwPortOverride, ...settings } = input;
  const row = await db
    .insert(databases)
    .values({
      ...settings,
      fdwHostOverride: fdwHostOverride ?? null,
      fdwPortOverride: fdwPortOverride ?? null,
      ...(password === undefined ? {} : { encryptedPassword: encryptSecret(password) }),
    })
    .returning()
    .then(insertedRow);
  return toDatabase(row);
}

/**
 * Changes a database's settings, its password only when a new one is given, and whether it's
 * visible, and drops its foreign tables, which the next fdw query builds again from the new
 * settings.
 *
 * @throws {HttpError} a 404 when there's no such database, and a 409 when another one has the
 *   new name.
 */
export async function updateDatabase(
  id: string,
  changes: z.output<typeof updateDatabaseRequest>,
): Promise<Database> {
  const before = await findDatabase(id);
  if (changes.name !== undefined) await ensureNameIsFree(changes.name, id);

  const {
    name,
    host,
    port,
    fdwHostOverride,
    fdwPortOverride,
    dbname,
    username,
    sslMode,
    password,
    visible,
  } = changes;
  // Fields left undefined keep what they were; `updatedAt` is set so there's always one to set.
  const [updated] = await db
    .update(databases)
    .set({
      name,
      host,
      port,
      fdwHostOverride,
      fdwPortOverride,
      dbname,
      username,
      sslMode,
      visible,
      encryptedPassword: password === undefined ? undefined : encryptSecret(password),
      updatedAt: new Date(),
    })
    .where(eq(databases.id, id))
    .returning();
  if (!updated) throw new HttpError(404, "There's no such database");
  await closeTarget(id);
  await dropForeignTables(before.name, id);
  return toDatabase(updated);
}

/**
 * Deletes a database and its encrypted password, closes its pool, and drops its foreign tables,
 * with the user mapping's copy of its password.
 *
 * @throws {HttpError} a 404 when there's no such database.
 */
export async function deleteDatabase(id: string): Promise<void> {
  const row = await findDatabase(id);
  await db.delete(databases).where(eq(databases.id, id));
  await closeTarget(id);
  await dropForeignTables(row.name);
}

/**
 * Answers the databases someone can explore, by name: every one for an admin, only the
 * visible ones for anyone else.
 */
export async function listExplorableDatabases(user: SessionUser): Promise<ExplorableDatabase[]> {
  return db.query.databases.findMany({
    columns: { id: true, name: true },
    where: user.role === "admin" ? {} : { visible: true },
    orderBy: { name: "asc" },
  });
}

/**
 * Answers the database `id` names, by id and name, checking that `user` can explore it.
 *
 * @throws {HttpError} a 404 when it names no database, or a hidden one and `user` isn't an
 *   admin.
 */
export async function findExplorableDatabase(
  id: string,
  user: SessionUser,
): Promise<ExplorableDatabase> {
  const row = await db.query.databases.findFirst({
    columns: { id: true, name: true, visible: true },
    where: { id },
  });
  if (!row || (!row.visible && user.role !== "admin")) {
    throw new HttpError(404, "There's no such database");
  }
  return { id: row.id, name: row.name };
}

/**
 * Answers a database someone can explore, with its password decrypted to open its pool.
 *
 * @throws {HttpError} a 404 when there's no such database, or it's hidden and `user` isn't an
 *   admin, and a 500 when its password can't be decrypted.
 */
export async function explorableTarget(id: string, user: SessionUser): Promise<PooledTarget> {
  const row = await findDatabase(id);
  if (!row.visible && user.role !== "admin") {
    throw new HttpError(404, "There's no such database");
  }
  return decrypted(row);
}

// A database's target, saying as an HTTP error when its password can't be decrypted.
function decrypted(row: DatabaseRow): FdwTarget {
  try {
    return fdwTargetOf(row);
  } catch {
    throw new HttpError(
      500,
      `${row.name}'s password can't be decrypted, since PG_SELECT1_SECRET_KEY has changed. An admin can enter it again.`,
    );
  }
}

/** Answers the ids of the visible databases. */
export async function listVisibleDatabaseIds(): Promise<Set<string>> {
  const rows = await db.query.databases.findMany({
    columns: { id: true },
    where: { visible: true },
  });
  return new Set(rows.map((row) => row.id));
}

/**
 * Answers the visible databases, each with its password decrypted and where pg_select1's
 * database server reaches it, for an fdw query. Hidden ones are left out, for admins too: every fdw
 * query runs as the one `select1_query` role, so what one person's query can read, anyone's can.
 * Those whose password can't be decrypted are left out too.
 */
export async function listVisibleTargets(): Promise<FdwTarget[]> {
  return decryptable(await db.query.databases.findMany({ where: { visible: true } }));
}

// The rows' targets, without those whose password can't be decrypted.
function decryptable(rows: readonly DatabaseRow[]): FdwTarget[] {
  return rows.flatMap((row) => {
    try {
      return [fdwTargetOf(row)];
    } catch {
      return [];
    }
  });
}

/**
 * Answers every database with its password decrypted to open its pool, for work done for
 * nobody in particular, like a background job's. Those whose password can't be decrypted, since
 * `PG_SELECT1_SECRET_KEY` has changed, are left out.
 */
export async function listTargets(): Promise<PooledTarget[]> {
  return decryptable(await db.query.databases.findMany());
}

/**
 * Tests a saved database with its saved settings and password.
 *
 * @throws {HttpError} a 404 when there's no such database.
 */
export async function testDatabase(id: string): Promise<TestConnectionResult> {
  return testWithSaved(await findDatabase(id), {});
}

/**
 * Tests settings before they're saved, as a form has them. Without a password, the one saved
 * for `databaseId` is used, if any.
 *
 * @throws {HttpError} a 404 when `databaseId` names no database.
 */
export async function testSettings(
  input: z.output<typeof testDatabaseRequest>,
): Promise<TestConnectionResult> {
  const { databaseId, ...target } = input;
  if (databaseId === undefined || target.password !== undefined) return testTarget(target);
  return testWithSaved(await findDatabase(databaseId), target);
}

async function testWithSaved(
  row: DatabaseRow,
  overrides: Partial<Target>,
): Promise<TestConnectionResult> {
  let saved: Target;
  try {
    saved = targetOf(row);
  } catch {
    return {
      ok: false,
      error:
        "The saved password can't be decrypted, since PG_SELECT1_SECRET_KEY has changed. Enter it again.",
    };
  }
  return testTarget({ ...saved, ...overrides, password: saved.password });
}
