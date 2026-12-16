import { createDashboardRequest, updateDashboardRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  updateDashboard,
} from "./service";

const dashboardParams = z.object({ id: z.uuid({ message: "There's no such dashboard" }) });

/**
 * Dashboards, for anyone signed in: listing the ones they see (every global one and their own
 * personal ones), making one, changing it, its queries included, and deleting it. Who may share
 * and change them goes as for saved queries.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/dashboards",
    access: "user",
    handler: async (c, user) => {
      return c.json({ dashboards: await listDashboards(user) });
    },
  },
  {
    method: "post",
    path: "/api/dashboards",
    access: "user",
    handler: async (c, user) => {
      const input = parseRequest(createDashboardRequest, await readBody(c));
      return c.json(await createDashboard(input, user), 201);
    },
  },
  {
    method: "get",
    path: "/api/dashboards/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(dashboardParams, c.req.param());
      return c.json(await getDashboard(id, user));
    },
  },
  {
    method: "patch",
    path: "/api/dashboards/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(dashboardParams, c.req.param());
      const changes = parseRequest(updateDashboardRequest, await readBody(c));
      return c.json(await updateDashboard(id, changes, user));
    },
  },
  {
    method: "delete",
    path: "/api/dashboards/:id",
    access: "user",
    handler: async (c, user) => {
      const { id } = parseRequest(dashboardParams, c.req.param());
      await deleteDashboard(id, user);
      return c.body(null, 204);
    },
  },
];
