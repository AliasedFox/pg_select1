import { expect } from "bun:test";

import { database } from "@pg_select1/shared";
import { Client } from "pg";
import { z } from "zod";

import { db, insertedRow } from "../src/db";
import { databases } from "../src/schema";
import { request, signedInAs } from "./api";

/** What an MCP client sends: a JSON-RPC message, accepting JSON or an event stream back. */
export function rpc(method: string, params: unknown, cookie?: string): RequestInit {
  return {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: {
      accept: "application/json, text/event-stream",
      ...(cookie === undefined ? {} : { cookie }),
    },
  };
}

// A tool's result: its structured content, or its error's text when it failed.
const toolResult = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })),
    structuredContent: z.unknown().optional(),
  }),
});

/** Calls an MCP tool as whoever `cookie` signs in, answering its result or its error. */
export async function callTool(name: string, args: Record<string, unknown>, cookie: string) {
  const res = await request("/api/mcp", rpc("tools/call", { name, arguments: args }, cookie));
  expect(res.status).toBe(200);
  return toolResult.parse(await res.json()).result;
}

/** Adds a database that's never connected to, for the tools that only name one. */
export async function addDatabase(visible: boolean): Promise<{ id: string; name: string }> {
  const name = `mcp_${crypto.randomUUID().slice(0, 8)}`;
  const row = await db
    .insert(databases)
    .values({
      name,
      host: "localhost",
      port: 5432,
      dbname: "postgres",
      username: "postgres",
      sslMode: "disable",
      visible,
    })
    .returning({ id: databases.id })
    .then(insertedRow);
  return { id: row.id, name };
}

/** Where a target made by {@link createTarget} is, and how its owner signs in to it. */
export interface Target {
  host: string;
  port: number;
  dbname: string;
  username: string;
  password: string;
  sslMode: string;
}

/**
 * Makes a database of its own in the test run's Postgres, `<name>_target`, owned by
 * `<name>_reader`, for the tools that read a target: a `shop` of products and orders, an
 * `accounting` to search, and a `bulk` of more tables than a page holds, 4 + 205 + 2 in all.
 */
export async function createTarget(name: string): Promise<Target> {
  const url = new URL(process.env.DATABASE_URL ?? "");
  const target = {
    host: url.hostname,
    port: Number(url.port),
    dbname: `${name}_target`,
    username: `${name}_reader`,
    password: `pw-${crypto.randomUUID()}`,
    sslMode: "disable",
  };

  const superuser = new Client({ connectionString: url.toString() });
  await superuser.connect();
  await superuser.query(`CREATE ROLE ${target.username} LOGIN PASSWORD '${target.password}'`);
  await superuser.query(`CREATE DATABASE ${target.dbname} OWNER ${target.username}`);
  await superuser.end();

  const owner = new Client({ ...target, database: target.dbname, user: target.username });
  await owner.connect();
  await owner.query(`
    CREATE SCHEMA shop;
    CREATE TABLE shop.products (id int8 PRIMARY KEY, name text NOT NULL);
    CREATE TABLE shop.orders (
      id int8 PRIMARY KEY,
      product_id int8 NOT NULL REFERENCES shop.products (id),
      quantity int NOT NULL
    );
    INSERT INTO shop.products VALUES (1, 'Kettle'), (2, 'Toaster');
    INSERT INTO shop.orders VALUES (1, 1, 2), (2, 1, 1), (3, 2, 5);

    -- To search: a_b and axb tell a search for a_b apart from a LIKE pattern.
    CREATE SCHEMA accounting;
    CREATE TABLE accounting.accounting_billing (id int);
    CREATE TABLE accounting."Billing_Runs" (id int);
    CREATE TABLE accounting.a_b (id int);
    CREATE TABLE accounting.axb (id int);

    CREATE SCHEMA bulk;
    DO $$ BEGIN
      FOR i IN 1..205 LOOP
        EXECUTE format('CREATE TABLE bulk.%I (id int)', 't' || lpad(i::text, 3, '0'));
      END LOOP;
    END $$;
  `);
  await owner.end();
  return target;
}

/** Adds `target` to pg_select1 as an admin does, visible to everyone unless said otherwise. */
export async function addTarget(target: Target, visible = true) {
  const admin = await signedInAs("admin");
  const res = await request("/api/databases", {
    method: "POST",
    body: JSON.stringify({
      name: `mcp_${crypto.randomUUID().slice(0, 8)}`,
      ...target,
      visible,
    }),
    headers: { cookie: admin.cookie },
  });
  expect(res.status).toBe(201);
  return database.parse(await res.json());
}
