import { updateSettingsRequest } from "@pg_select1/shared";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import { readSettings, updateSettings } from "./service";

/**
 * pg_select1's settings, for admins only: reading them (`GET /api/settings`) and changing them
 * (`PATCH /api/settings`). What goes by them reads them as it runs, like the catalog job on its
 * next check.
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/settings",
    access: "admin",
    handler: async (c) => {
      return c.json(await readSettings());
    },
  },
  {
    method: "patch",
    path: "/api/settings",
    access: "admin",
    handler: async (c) => {
      return c.json(await updateSettings(parseRequest(updateSettingsRequest, await readBody(c))));
    },
  },
];
