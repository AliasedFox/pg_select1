import type { Endpoint } from "../endpoint";
import type { Job } from "../job";
import { endpoints as alert } from "./alert/api";
import { checkAlertsJob } from "./alert/check";
import { endpoints as dashboard } from "./dashboard/api";
import { endpoints as database } from "./database/api";
import { endpoints as explore } from "./explore/api";
import { refreshCatalogsJob } from "./explore/catalog";
import { endpoints as folder } from "./folder/api";
import { endpoints as health } from "./health/api";
import { endpoints as mcp } from "./mcp/api";
import { endpoints as query } from "./query/api";
import { endpoints as settings } from "./settings/api";
import { endpoints as user } from "./user/api";
import { deleteExpiredSignInsJob } from "./user/housekeeping";

/** Every module's endpoints, in the order they're mounted. */
export const endpoints: Endpoint[] = [
  ...health,
  ...user,
  ...database,
  ...explore,
  ...folder,
  ...query,
  ...dashboard,
  ...alert,
  ...settings,
  ...mcp,
];

/** Every module's background jobs, which the API process works. */
export const jobs: Job[] = [refreshCatalogsJob, deleteExpiredSignInsJob, checkAlertsJob];
