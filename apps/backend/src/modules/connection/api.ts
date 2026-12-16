import {
  createConnectionRequest,
  testConnectionRequest,
  updateConnectionRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createConnection,
  deleteConnection,
  listConnections,
  testConnection,
  testSettings,
  updateConnection,
} from "./service";

const connectionParams = z.object({ id: z.uuid({ message: "There's no such connection" }) });

/**
 * Managing connections, for admins only: listing, adding, changing, deleting and testing them,
 * saved or not. No answer ever holds a password.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/connections",
    access: "admin",
    handler: async (c) => {
      return c.json({ connections: await listConnections() });
    },
  },
  {
    method: "post",
    path: "/api/connections",
    access: "admin",
    handler: async (c) => {
      const input = parseRequest(createConnectionRequest, await readBody(c));
      return c.json(await createConnection(input), 201);
    },
  },
  {
    method: "post",
    path: "/api/connections/test",
    access: "admin",
    handler: async (c) => {
      const input = parseRequest(testConnectionRequest, await readBody(c));
      return c.json(await testSettings(input));
    },
  },
  {
    method: "patch",
    path: "/api/connections/:id",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      const changes = parseRequest(updateConnectionRequest, await readBody(c));
      return c.json(await updateConnection(id, changes));
    },
  },
  {
    method: "delete",
    path: "/api/connections/:id",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      await deleteConnection(id);
      return c.body(null, 204);
    },
  },
  {
    method: "post",
    path: "/api/connections/:id/test",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(connectionParams, c.req.param());
      return c.json(await testConnection(id));
    },
  },
];
