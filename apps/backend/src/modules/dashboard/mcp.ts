import {
  createDashboardRequest,
  dashboard,
  dashboardSummary,
  updateDashboardRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import { type McpTools, register, tool } from "../../mcp";
import { folderPath, folderPaths, folderToPutIn, located, withFolder } from "../folder/mcp";
import { listFolders } from "../folder/service";
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  updateDashboard,
} from "./service";

const dashboardId = z
  .uuid({ message: "There's no such dashboard" })
  .describe(`The dashboard's id, from ${tool.listDashboards}`);

const locatedDashboard = dashboard.extend({ folderPath });

// What each dashboard tool says about the fields it takes, so a client fills them in right.
const dashboardFields =
  "`scope` is `private` (only you see it) or `public` (everyone signed in; only editors and " +
  "admins can share one). `refreshMinutes` is how often it runs its queries again while it's " +
  "open: 3, 5, 10, 15, 30 or 60, or null for only when asked. `items` is what's on it, first " +
  "one first: each a saved query, `{ savedQueryId }`, or a title over the queries after it, " +
  "`{ title }`; each query at most once, 50 items at most. `folderId` is the folder of " +
  `dashboards it's in, of its scope, from ${tool.listFolders}.`;

/** Registers the MCP tools that list, get, make, change and delete dashboards. */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listDashboards,
    {
      title: "List dashboards",
      description:
        "Lists the dashboards in pg_select1 that you see, by name: every public one and your " +
        "private ones, each with how many queries are on it, the folder it's in and whether " +
        "you can change it.",
      outputSchema: z.object({ dashboards: z.array(dashboardSummary.extend({ folderPath })) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const [dashboards, folders] = await Promise.all([listDashboards(user), listFolders(user)]);
      const paths = folderPaths(folders);
      return { dashboards: dashboards.map((d) => located(d, paths)) };
    },
  );

  register(
    server,
    tool.getDashboard,
    {
      title: "Get dashboard",
      description:
        "Answers one dashboard with what's on it, in order: saved queries, with their SQL, and " +
        "titles. A query's `savedQuery` is null when it's someone else's private query.",
      inputSchema: z.object({ id: dashboardId }),
      outputSchema: locatedDashboard,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => withFolder(getDashboard(id, user), user),
  );

  register(
    server,
    tool.createDashboard,
    {
      title: "Create dashboard",
      description: `Makes a dashboard, private unless \`scope\` says public. ${dashboardFields}`,
      inputSchema: createDashboardRequest.extend({ folderId: folderToPutIn.default(null) }),
      outputSchema: locatedDashboard,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (input) => withFolder(createDashboard(input, user), user),
  );

  register(
    server,
    tool.updateDashboard,
    {
      title: "Update dashboard",
      description:
        "Changes the fields given of a dashboard you can change. `items`, when given, replaces " +
        `everything on it, so send the whole list, from ${tool.getDashboard}, to add, remove or ` +
        "move one. A null or blank `description` removes it. Only its owner can change its " +
        "`scope`, which takes it out of its folder unless `folderId` gives one of its new " +
        `scope. ${dashboardFields}`,
      inputSchema: updateDashboardRequest.extend({
        id: dashboardId,
        folderId: folderToPutIn.optional(),
      }),
      outputSchema: locatedDashboard,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id, ...changes }) => withFolder(updateDashboard(id, changes, user), user),
  );

  register(
    server,
    tool.deleteDashboard,
    {
      title: "Delete dashboard",
      description: "Deletes a dashboard you can change, for good. The saved queries on it stay.",
      inputSchema: z.object({ id: dashboardId }),
      outputSchema: z.object({ deleted: z.string() }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      await deleteDashboard(id, user);
      return { deleted: id };
    },
  );
};
