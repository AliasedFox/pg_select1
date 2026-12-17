import {
  createDatabaseRequest,
  testDatabaseRequest,
  updateDatabaseRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createDatabase,
  deleteDatabase,
  listDatabases,
  testDatabase,
  testSettings,
  updateDatabase,
} from "./service";

const databaseParams = z.object({ id: z.uuid({ message: "There's no such database" }) });

/**
 * Managing databases, for admins only: listing, adding, changing, deleting and testing them,
 * saved or not. No answer ever holds a password.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/databases",
    access: "admin",
    handler: async (c) => {
      return c.json({ databases: await listDatabases() });
    },
  },
  {
    method: "post",
    path: "/api/databases",
    access: "admin",
    handler: async (c) => {
      const input = parseRequest(createDatabaseRequest, await readBody(c));
      return c.json(await createDatabase(input), 201);
    },
  },
  {
    method: "post",
    path: "/api/databases/test",
    access: "admin",
    handler: async (c) => {
      const input = parseRequest(testDatabaseRequest, await readBody(c));
      return c.json(await testSettings(input));
    },
  },
  {
    method: "patch",
    path: "/api/databases/:id",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(databaseParams, c.req.param());
      const changes = parseRequest(updateDatabaseRequest, await readBody(c));
      return c.json(await updateDatabase(id, changes));
    },
  },
  {
    method: "delete",
    path: "/api/databases/:id",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(databaseParams, c.req.param());
      await deleteDatabase(id);
      return c.body(null, 204);
    },
  },
  {
    method: "post",
    path: "/api/databases/:id/test",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(databaseParams, c.req.param());
      return c.json(await testDatabase(id));
    },
  },
];
