import { createSavedQueryRequest, updateSavedQueryRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createSavedQuery,
  deleteSavedQuery,
  getSavedQuery,
  listSavedQueries,
  updateSavedQuery,
} from "./service";

const savedQueryParams = z.object({ id: z.uuid({ message: "There's no such saved query" }) });

/**
 * Saved queries, for anyone signed in: listing the ones they see (every global one and their
 * own personal ones), saving one, changing it and deleting it. Viewers save personal queries
 * only; editors and admins can also share them with everyone and change any global one.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/saved-queries",
    access: "user",
    handler: async (c, user) => {
      return c.json({ savedQueries: await listSavedQueries(user) });
    },
  },
  {
    method: "post",
    path: "/api/saved-queries",
    access: "user",
    handler: async (c, user) => {
      const input = parseRequest(createSavedQueryRequest, await readBody(c));
      return c.json(await createSavedQuery(input, user), 201);
    },
  },
  {
    method: "get",
    path: "/api/saved-queries/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(savedQueryParams, c.req.param());
      return c.json(await getSavedQuery(id, user));
    },
  },
  {
    method: "patch",
    path: "/api/saved-queries/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(savedQueryParams, c.req.param());
      const changes = parseRequest(updateSavedQueryRequest, await readBody(c));
      return c.json(await updateSavedQuery(id, changes, user));
    },
  },
  {
    method: "delete",
    path: "/api/saved-queries/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(savedQueryParams, c.req.param());
      await deleteSavedQuery(id, user);
      return c.body(null, 204);
    },
  },
];
