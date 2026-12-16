import { afterAll, expect, test } from "bun:test";

import { connection, errorResponse, fdwOverview, queryResult } from "@pg_select1/shared";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { Wait } from "testcontainers";

import { request, signedInAs } from "../../../test/api";
import { db } from "../../db";
import { refreshCatalogs } from "./catalog";

// Two target databases, shop and crm, on a Postgres of their own, which pg_select1's database
// server reaches by its alias on the test run's network, as postgres_fdw would another server.
const targets = await new PostgreSqlContainer("postgres:17-alpine")
  .withNetworkMode(process.env.TEST_NETWORK ?? "")
  .withNetworkAliases("targets")
  .withWaitStrategy(Wait.forHealthCheck())
  .start();
afterAll(async () => {
  await targets.stop();
});

const password = `pw-${crypto.randomUUID()}`;
const superuser = new Client({ connectionString: targets.getConnectionUri() });
await superuser.connect();
await superuser.query(`CREATE ROLE reader LOGIN PASSWORD '${password}'`);
await superuser.query("CREATE DATABASE shop OWNER reader");
await superuser.query("CREATE DATABASE crm OWNER reader");
await superuser.end();

// A foreign table of shop's own, which takes a superuser to make.
const shopSuperuser = new Client({
  connectionString: targets.getConnectionUri().replace(/\/[^/]*$/, "/shop"),
});
await shopSuperuser.connect();
await shopSuperuser.query(`
  CREATE EXTENSION postgres_fdw;
  CREATE SERVER elsewhere FOREIGN DATA WRAPPER postgres_fdw;
  CREATE FOREIGN TABLE public.remote (id int) SERVER elsewhere;
`);
await shopSuperuser.end();

async function seed(database: string, sql: string): Promise<void> {
  const client = new Client({
    host: targets.getHost(),
    port: targets.getMappedPort(5432),
    database,
    user: "reader",
    password,
  });
  await client.connect();
  await client.query(sql);
  await client.end();
}

await seed(
  "shop",
  `CREATE TYPE public.status AS ENUM ('placed', 'paid');
   CREATE TABLE public.orders (id int8 PRIMARY KEY, customer_id int8, status public.status);
   INSERT INTO public.orders VALUES (1, 10, 'paid'), (2, 11, 'placed');
   CREATE SCHEMA billing;
   CREATE TABLE billing.invoices (order_id int8, amount numeric(10, 2));
   INSERT INTO billing.invoices VALUES (1, 24.50);`,
);
await seed(
  "crm",
  `CREATE TABLE public.customers (id int8 PRIMARY KEY, email text);
   INSERT INTO public.customers VALUES (10, 'ada@example.com'), (11, 'grace@example.com');`,
);

const admin = await signedInAs("admin");

async function addConnection(database: string, overrides: Record<string, unknown> = {}) {
  const res = await request("/api/connections", {
    method: "POST",
    headers: { cookie: admin.cookie },
    body: JSON.stringify({
      name: `${database}_${crypto.randomUUID().slice(0, 8)}`,
      host: targets.getHost(),
      port: targets.getMappedPort(5432),
      fdwHostOverride: "targets",
      fdwPortOverride: 5432,
      database,
      username: "reader",
      password,
      sslMode: "disable",
      visible: true,
      ...overrides,
    }),
  });
  expect(res.status).toBe(201);
  return connection.parse(await res.json());
}

function run(sql: string, cookie = admin.cookie): Promise<Response> {
  return request("/api/explore/fdw-query", {
    method: "POST",
    headers: { cookie },
    body: JSON.stringify({ sql }),
  });
}

async function rows(sql: string): Promise<(string | null)[][]> {
  const res = await run(sql);
  const body: unknown = await res.json();
  expect({ status: res.status, body }).toMatchObject({ status: 200 });
  return queryResult.parse(body).rows;
}

async function failure(sql: string, cookie?: string) {
  const res = await run(sql, cookie);
  return { status: res.status, error: errorResponse.parse(await res.json()).error };
}

const shop = await addConnection("shop");
const crm = await addConnection("crm");

test("joins tables of every connection, as <connection>__<schema>.<table>", async () => {
  expect(
    await rows(
      `SELECT o.id, c.email, i.amount
         FROM ${shop.name}__public.orders o
         JOIN ${crm.name}__public.customers c ON c.id = o.customer_id
         LEFT JOIN ${shop.name}__billing.invoices i ON i.order_id = o.id
        ORDER BY o.id`,
    ),
  ).toEqual([
    ["1", "ada@example.com", "24.50"],
    ["2", "grace@example.com", null],
  ]);
});

test("leaves out a target's own foreign tables", async () => {
  const { error } = await failure(`SELECT * FROM ${shop.name}__public.remote`);

  expect(error).toContain("does not exist");
});

test("reads a column of the target's own type as text, and filters on it", async () => {
  expect(await rows(`SELECT id FROM ${shop.name}__public.orders WHERE status = 'paid'`)).toEqual([
    ["1"],
  ]);
});

test("runs in its own database as select1_query, which can't read pg_select1's", async () => {
  expect(await rows("SELECT current_database(), current_user")).toEqual([
    ["pg_select1_fdw", "select1_query"],
  ]);
  const schemas = new Client({ connectionString: process.env.DATABASE_URL });
  await schemas.connect();
  const { rowCount } = await schemas.query(
    "SELECT FROM pg_namespace WHERE starts_with(nspname, $1)",
    [`${shop.name}__`],
  );
  await schemas.end();
  expect(rowCount).toBe(0);
});

test("can't read the passwords in the user mappings, or write", async () => {
  const mappings = await rows("SELECT umoptions FROM pg_user_mappings");
  expect(mappings.length).toBeGreaterThan(0);
  expect(mappings.every(([options]) => options === null)).toBe(true);

  const { status, error } = await failure(`DELETE FROM ${shop.name}__public.orders`);
  expect(status).toBe(502);
  expect(error).toContain("read-only transaction");
});

test("leaves out hidden connections, even after an admin's fdw query", async () => {
  const hidden = await addConnection("crm", { visible: false });
  const viewer = await signedInAs("viewer");
  const sql = `SELECT * FROM ${hidden.name}__public.customers`;

  // An admin's query first, which once built every connection the admin can explore.
  expect((await failure(sql)).error).toContain("does not exist");
  const { status, error } = await failure(sql, viewer.cookie);
  expect(status).toBe(502);
  expect(error).toContain("does not exist");
});

test("drops what the fdw database has for a connection that's gone", async () => {
  // As a build that commits after its connection is deleted would leave it.
  const fdwDatabase = new URL(process.env.DATABASE_URL ?? "");
  fdwDatabase.pathname = "/pg_select1_fdw";
  async function inFdw(sql: string): Promise<number> {
    const client = new Client({ connectionString: fdwDatabase.toString() });
    await client.connect();
    const { rowCount } = await client.query(sql);
    await client.end();
    return rowCount ?? 0;
  }
  await inFdw(`CREATE SERVER gone FOREIGN DATA WRAPPER postgres_fdw;
    CREATE USER MAPPING FOR select1_query SERVER gone OPTIONS (user 'x', password 'secret');
    CREATE SCHEMA gone__public`);

  await rows("SELECT 1");

  expect(await inFdw("SELECT FROM pg_foreign_server WHERE srvname = 'gone'")).toBe(0);
  expect(await inFdw("SELECT FROM pg_namespace WHERE nspname = 'gone__public'")).toBe(0);
});

test("drops a connection's foreign tables when it's renamed", async () => {
  const renamed = await addConnection("crm");
  await rows(`SELECT count(*) FROM ${renamed.name}__public.customers`);

  await request(`/api/connections/${renamed.id}`, {
    method: "PATCH",
    headers: { cookie: admin.cookie },
    body: JSON.stringify({ name: `${renamed.name}x` }),
  });

  const { error } = await failure(`SELECT count(*) FROM ${renamed.name}__public.customers`);
  expect(error).toContain("does not exist");
  expect(await rows(`SELECT count(*) FROM ${renamed.name}x__public.customers`)).toEqual([["2"]]);
});

test("builds a connection's foreign tables again only when its tables change", async () => {
  // A foreign table's oid stays the same until it's dropped and created again.
  const fdwDatabase = new URL(process.env.DATABASE_URL ?? "");
  fdwDatabase.pathname = "/pg_select1_fdw";
  async function oidOfOrders(): Promise<string | undefined> {
    const client = new Client({ connectionString: fdwDatabase.toString() });
    await client.connect();
    const { rows: found } = await client.query<{ oid: string }>(
      "SELECT to_regclass($1)::oid::text AS oid",
      [`${shop.name}__public.orders`],
    );
    await client.end();
    return found[0]?.oid;
  }
  await rows(`SELECT count(*) FROM ${shop.name}__public.orders`);
  const built = await oidOfOrders();

  await refreshCatalogs();
  await rows(`SELECT count(*) FROM ${shop.name}__public.orders`);
  expect(await oidOfOrders()).toBe(built);

  await seed("shop", "ALTER TABLE public.orders ADD COLUMN note text");
  await refreshCatalogs();
  expect(await rows(`SELECT note FROM ${shop.name}__public.orders WHERE id = 1`)).toEqual([[null]]);
  expect(await oidOfOrders()).not.toBe(built);
});

test("logs each build and drop in fdw_builds", async () => {
  const logged = await addConnection("crm");
  await rows(`SELECT count(*) FROM ${logged.name}__public.customers`);
  await rows(`SELECT count(*) FROM ${logged.name}__public.customers`);
  await request(`/api/connections/${logged.id}`, {
    method: "DELETE",
    headers: { cookie: admin.cookie },
  });

  const log = await db.query.fdwBuilds.findMany({
    columns: { action: true, connectionId: true, tableCount: true },
    where: { connectionName: logged.name },
    orderBy: { createdAt: "asc" },
  });
  // Built once, though queried twice, and dropped with the connection, whose id is gone with it.
  expect(log).toEqual([
    { action: "build", connectionId: null, tableCount: 1 },
    { action: "drop", connectionId: null, tableCount: null },
  ]);
});

test("says which databases it reads, with their tables, and which it leaves out and why", async () => {
  const hidden = await addConnection("crm", { visible: false });
  const passwordless = await addConnection("crm", { password: "" });
  const viewer = await signedInAs("viewer");
  async function overview(cookie: string) {
    const res = await request("/api/explore/fdw", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = fdwOverview.parse(await res.json());
    if (!body.available) throw new Error(body.reason);
    return body;
  }

  const forAdmin = await overview(admin.cookie);
  const shopTables = forAdmin.databases.find((d) => d.id === shop.id)?.tables;
  // By its own schema names, without its own foreign table.
  expect(shopTables?.map((t) => `${t.schema}.${t.name}`).toSorted()).toEqual([
    "billing.invoices",
    "public.orders",
  ]);
  expect(forAdmin.leftOut).toContainEqual({
    id: hidden.id,
    name: hidden.name,
    reason: "It's hidden, and only visible databases are queried together.",
  });
  expect(forAdmin.leftOut).toContainEqual({
    id: passwordless.id,
    name: passwordless.name,
    reason: "It has no password, which postgres_fdw needs.",
  });

  // Hidden ones aren't for a viewer to know of.
  const forViewer = await overview(viewer.cookie);
  expect(forViewer.leftOut.map((c) => c.id)).not.toContain(hidden.id);
  expect(forViewer.leftOut.map((c) => c.id)).toContain(passwordless.id);
});
