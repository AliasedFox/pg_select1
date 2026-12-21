import { afterAll, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

import { Client } from "pg";

import { type EmbeddedMigrations, migrateDatabase } from "./migrate";

const MIGRATIONS_DIR = resolve(import.meta.dir, "../migrations");

// Every migration's folder, first one first.
const migrationNames = readdirSync(MIGRATIONS_DIR).sort();

// Every migration, embedded as an executable has them.
const embedded: EmbeddedMigrations = Object.fromEntries(
  await Promise.all(
    migrationNames.map(async (name): Promise<[string, string]> => [
      name,
      await Bun.file(resolve(MIGRATIONS_DIR, name, "migration.sql")).text(),
    ]),
  ),
);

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

// The migrations a database has recorded as applied, first one first.
async function appliedTo(url: string): Promise<{ name: string; hash: string }[]> {
  return withClient(url, async (c) => {
    const { rows } = await c.query<{ name: string; hash: string }>(
      "SELECT name, hash FROM drizzle.__drizzle_migrations ORDER BY id",
    );
    return rows;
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

    const applied = await appliedTo(url);
    expect(applied.map((m) => m.name)).toEqual(migrationNames);
  });

  test("records the same migrations whether they're read from the folder or embedded", async () => {
    const fromFolder = await makeDatabase();
    const fromEmbedded = await makeDatabase();

    await migrateDatabase(undefined, fromFolder);
    await migrateDatabase(embedded, fromEmbedded);

    expect(await appliedTo(fromEmbedded)).toEqual(await appliedTo(fromFolder));
    // A database migrated by one finds nothing to do with the other.
    await migrateDatabase(undefined, fromEmbedded);
    expect(await appliedTo(fromEmbedded)).toHaveLength(migrationNames.length);
  });

  test("applies only what's new to a database that has the earlier migrations", async () => {
    const url = await makeDatabase();
    const [first] = migrationNames;
    await migrateDatabase({ [first!]: embedded[first!]! }, url);

    await migrateDatabase(undefined, url);

    const applied = await appliedTo(url);
    expect(applied.map((m) => m.name)).toEqual(migrationNames);
  });

  test("migrates once when several processes start at the same time", async () => {
    const url = await makeDatabase();

    await Promise.all([1, 2, 3].map(() => migrateDatabase(undefined, url)));

    const applied = await appliedTo(url);
    expect(applied.map((m) => m.name)).toEqual(migrationNames);
  });
});
