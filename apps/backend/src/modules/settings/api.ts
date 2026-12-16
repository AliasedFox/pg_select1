import { updateSettingsRequest } from "@pg_select1/shared";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import { scheduleCatalogRefresh } from "../explore/catalog";
import { readSettings, updateSettings } from "./service";

/**
 * pg_select1's settings, for admins only: reading them (`GET /api/settings`) and changing them
 * (`PATCH /api/settings`), which takes effect at once, as on how often the catalog is read.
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
      const settings = await updateSettings(parseRequest(updateSettingsRequest, await readBody(c)));
      await scheduleCatalogRefresh(settings.catalogRefreshMinutes);
      return c.json(settings);
    },
  },
];
