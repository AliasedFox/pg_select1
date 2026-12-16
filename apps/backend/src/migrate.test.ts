import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

import { Client } from "pg";

import { migrateDatabase } from "./migrate";

// The contract Prisma's last migration left, which a database must be at to be taken over.
const LAST_PRISMA_CONTRACT = "d99cfff486217d7bf81a6cf231ba09f535d9c4d899ae3d99fdda64681216422d";

const MIGRATIONS_DIR = resolve(import.meta.dir, "../migrations");

// Every migration's folder, first one first.
const migrationNames = readdirSync(MIGRATIONS_DIR).sort();

// The first migration alone, as Prisma's last left the schema, embedded as an executable has it.
const baseline = {
  [migrationNames[0]!]: await Bun.file(
    resolve(MIGRATIONS_DIR, migrationNames[0]!, "migration.sql"),
  ).text(),
};

const made: string[] = [];

async function withClient<T>(url: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

// A database of its own on the test server, answering its URL.
async function makeDatabase(): Promise<string> {
  const name = `migrate_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const url = new URL(process.env.DATABASE_URL!);
  await withClient(url.toString(), (c) => c.query(`CREATE DATABASE ${name}`));
  made.push(name);
  url.pathname = `/${name}`;
  return url.toString();
}

// Makes a database migrated by Drizzle look as Prisma left it: its indexes and checks named with
// Prisma's hash, Prisma's marker, and no Drizzle bookkeeping.
async function makePrismaLike(url: string, contract = LAST_PRISMA_CONTRACT): Promise<void> {
  await migrateDatabase(baseline, url);
  await withClient(url, async (c) => {
    const indexes = await c.query<{ name: string }>(
      "SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%\\_idx'",
    );
    for (const { name } of indexes.rows) {
      await c.query(`ALTER INDEX "${name}" RENAME TO "${name}_1a2b3c4d"`);
    }
    const checks = await c.query<{ table: string; name: string }>(`
      SELECT t.relname AS table, c.conname AS name FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        WHERE c.contype = 'c' AND t.relnamespace = 'public'::regnamespace
    `);
    for (const { table, name } of checks.rows) {
      await c.query(`ALTER TABLE "${table}" RENAME CONSTRAINT "${name}" TO "${name}_5e6f7a8b"`);
    }
    await c.query("DROP SCHEMA drizzle CASCADE");
    await c.query("CREATE SCHEMA prisma_contract");
    await c.query("CREATE TABLE prisma_contract.marker (space text PRIMARY KEY, core_hash text)");
    await c.query("INSERT INTO prisma_contract.marker VALUES ('app', $1)", [contract]);
  });
}

// The names of the public schema's indexes and checks, in order.
async function namesOf(url: string): Promise<string[]> {
  return withClient(url, async (c) => {
    const { rows } = await c.query<{ name: string }>(`
      SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'
      UNION ALL
      SELECT c.conname FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
        WHERE c.contype = 'c' AND t.relnamespace = 'public'::regnamespace
      ORDER BY 1
    `);
    return rows.map((row) => row.name);
  });
}

async function schemasOf(url: string): Promise<string[]> {
  return withClient(url, async (c) => {
    const { rows } = await c.query<{ name: string }>(
      "SELECT nspname AS name FROM pg_namespace WHERE nspname IN ('drizzle', 'prisma_contract') ORDER BY 1",
    );
    return rows.map((row) => row.name);
  });
}

afterAll(async () => {
  const url = process.env.DATABASE_URL!;
  await withClient(url, async (c) => {
    for (const name of made) await c.query(`DROP DATABASE IF EXISTS ${name}`);
  });
});

describe("migrateDatabase", () => {
  test("migrates an empty database, and does nothing the second time", async () => {
    const url = await makeDatabase();

    await migrateDatabase(undefined, url);
    await migrateDatabase(undefined, url);

    const applied = await withClient(url, (c) =>
      c.query<{ name: string }>("SELECT name FROM drizzle.__drizzle_migrations"),
    );
    expect(applied.rows).toHaveLength(migrationNames.length);
    expect(await namesOf(url)).toContain("saved_queries_fdw_no_connection");
  });

  test("takes over a database Prisma migrated, keeping its rows", async () => {
    const fresh = await makeDatabase();
    await migrateDatabase(undefined, fresh);
    const url = await makeDatabase();
    await makePrismaLike(url);
    await withClient(url, (c) =>
      c.query(
        "INSERT INTO users (id, name, email, created_at, updated_at) VALUES ($1, 'Ada', 'ada@example.com', now(), now())",
        [Bun.randomUUIDv7()],
      ),
    );

    await migrateDatabase(undefined, url);

    expect(await namesOf(url)).toEqual(await namesOf(fresh));
    expect(await schemasOf(url)).toEqual(["drizzle"]);
    const users = await withClient(url, (c) => c.query("SELECT email FROM users"));
    expect(users.rows).toEqual([{ email: "ada@example.com" }]);
    // Taken over once: the next start finds every migration applied.
    await migrateDatabase(undefined, url);
    const applied = await withClient(url, (c) =>
      c.query("SELECT name FROM drizzle.__drizzle_migrations"),
    );
    expect(applied.rows).toHaveLength(migrationNames.length);
  });

  test("refuses a database Prisma left at an earlier contract, changing nothing", async () => {
    const url = await makeDatabase();
    await makePrismaLike(url, "60c40b3dbea5f43700d18cc987ee766bbf4108384f76d5f711b577cb2053ef0d");
    const before = await namesOf(url);

    const error = await migrateDatabase(undefined, url).then(
      () => undefined,
      (reason: unknown) => reason,
    );

    expect(String(error)).toContain("not its last one");
    expect(await namesOf(url)).toEqual(before);
    expect(await schemasOf(url)).toEqual(["prisma_contract"]);
  });
});
