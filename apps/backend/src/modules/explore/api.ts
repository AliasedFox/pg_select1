import { runQueryRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import { listExplorableConnections } from "../connection/service";
import { catalogOf, listTables } from "./catalog";
import { describeFdw, runFdwQuery } from "./fdw";
import { defineFunction, describeTable, readTable, runQuery } from "./service";

const connectionParams = z.object({ id: z.uuid({ message: "There's no such connection" }) });

const tableQuery = z.object({
  schema: z.string({ message: "Name a schema" }).min(1, "Name a schema"),
  table: z.string({ message: "Name a table" }).min(1, "Name a table"),
});

// A function's arguments can be none, so only their being there is checked.
const functionQuery = z.object({
  schema: z.string({ message: "Name a schema" }).min(1, "Name a schema"),
  name: z.string({ message: "Name a function" }).min(1, "Name a function"),
  arguments: z.string({ message: "Give the function's arguments" }),
});

/**
 * Exploring connections, for anyone signed in: the connections they can explore (every one for
 * an admin, the visible ones for anyone else), a connection's tables and functions, the same
 * with every table's columns, from memory, for the SQL editor to complete, a table's
 * rows and how it's made (its columns, constraints, indexes and triggers), a function's
 * definition, and running a query of their own on one, or on every one at once with fdw, with
 * which ones that reads and the tables it gets. It all
 * runs directly on the connection's database, read-only, but an fdw query, which runs in the fdw
 * database through postgres_fdw.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/explore/connections",
    access: "user",
    handler: async (c, user) => {
      return c.json({ connections: await listExplorableConnections(user) });
    },
  },
  {
    method: "get",
    path: "/api/explore/connections/:id/tables",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      return c.json(await listTables(id, user));
    },
  },
  {
    method: "get",
    path: "/api/explore/connections/:id/catalog",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      return c.json(await catalogOf(id, user));
    },
  },
  {
    method: "get",
    path: "/api/explore/connections/:id/rows",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      const { schema, table } = parseRequest(tableQuery, c.req.query());
      return c.json(await readTable(id, schema, table, user));
    },
  },
  {
    method: "get",
    path: "/api/explore/connections/:id/structure",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      const { schema, table } = parseRequest(tableQuery, c.req.query());
      return c.json(await describeTable(id, schema, table, user));
    },
  },
  {
    method: "get",
    path: "/api/explore/connections/:id/function",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      const { schema, name, arguments: args } = parseRequest(functionQuery, c.req.query());
      return c.json(await defineFunction(id, schema, name, args, user));
    },
  },
  {
    method: "post",
    path: "/api/explore/connections/:id/query",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      const { sql, offset } = parseRequest(runQueryRequest, await readBody(c));
      return c.json(await runQuery(id, sql, user, offset));
    },
  },
  {
    method: "get",
    path: "/api/explore/fdw",
    access: "user",
    handler: async (c, user) => {
      return c.json(await describeFdw(user));
    },
  },
  {
    method: "post",
    path: "/api/explore/fdw-query",
    access: "user",
    handler: async (c, user) => {
      const { sql, offset } = parseRequest(runQueryRequest, await readBody(c));
      return c.json(await runFdwQuery(sql, user, offset));
    },
  },
];
