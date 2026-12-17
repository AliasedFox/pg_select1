import type { SslMode } from "@pg_select1/shared";
import { type ClientConfig, Pool, type PoolClient } from "pg";

/** Where a database is and who to connect to it as, with the password in plain text. */
export interface Target {
  host: string;
  port: number;
  dbname: string;
  username: string;
  password: string | undefined;
  sslMode: SslMode;
}

/**
 * The `pg` settings to open a connection to a target with, as pg_select1 always does: with its
 * own `application_name`, so the target's `pg_stat_activity` shows who's asking.
 */
export function clientConfig(target: Target): ClientConfig {
  return {
    host: target.host,
    port: target.port,
    database: target.dbname,
    user: target.username,
    password: target.password,
    application_name: "pg_select1",
    // `require` encrypts without checking who answers, like libpq's; `verify-full` checks the
    // certificate against the system's CAs and the host name, which Node does by default.
    ssl:
      target.sslMode === "disable"
        ? false
        : target.sslMode === "require"
          ? { rejectUnauthorized: false }
          : { rejectUnauthorized: true, servername: target.host },
  };
}

// A pool stays small, since each client is a backend on someone else's database, and lets its
// clients go after a minute without use.
const POOL_SIZE = 3;
const IDLE_MS = 60_000;
const CONNECT_TIMEOUT_MS = 10_000;

interface OpenPool {
  pool: Pool;
  // When the database's settings last changed: a pool opened before then is out of date.
  version: string;
}

const pools = new Map<string, OpenPool>();

/** A database to open a pool for: its id, its name, its target, and when its settings last changed. */
export interface PooledTarget {
  id: string;
  name: string;
  target: Target;
  updatedAt: Date;
}

/**
 * Connecting to a target failed, before any query ran. Its `cause` is what `pg` or the network
 * answered, which names the host, port, user or database, so it's for admins' eyes only.
 */
export class ConnectError extends Error {
  override name = "ConnectError";

  constructor(
    readonly database: PooledTarget,
    cause: unknown,
  ) {
    super(`Couldn't connect to ${database.name}`, { cause });
  }
}

function poolFor({ id, target, updatedAt }: PooledTarget): Pool {
  const version = updatedAt.toISOString();
  const open = pools.get(id);
  if (open?.version === version) return open.pool;
  if (open) void open.pool.end();

  const pool = new Pool({
    ...clientConfig(target),
    max: POOL_SIZE,
    idleTimeoutMillis: IDLE_MS,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    allowExitOnIdle: true,
  });
  pool.on("error", () => {
    // An idle client whose server went away; the pool drops it and the next query opens another.
  });
  pools.set(id, { pool, version });
  return pool;
}

/**
 * Runs `work` on a client from a database's pool, opening the pool on first use and again
 * when the database's settings have changed since, and gives the client back after.
 *
 * @throws {ConnectError} when the target can't be reached or refuses the connection, and as
 *   `pg` does when `work` fails.
 */
export async function withTarget<T>(
  database: PooledTarget,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  let client: PoolClient;
  try {
    client = await poolFor(database).connect();
  } catch (error) {
    throw new ConnectError(database, error);
  }
  let broken = false;
  try {
    return await work(client);
  } catch (error) {
    // A client whose query failed may be mid-transaction; a fresh one is safer than reusing it.
    broken = true;
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Closes a database's pool, if it has one, as when the database is deleted. */
export async function closeTarget(id: string): Promise<void> {
  const open = pools.get(id);
  if (!open) return;
  pools.delete(id);
  await open.pool.end();
}
