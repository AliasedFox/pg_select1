import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  createDashboardRequest,
  dashboard,
  dashboardList,
  explorableConnectionList,
  updateDashboardRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import packageJson from "../../../package.json" with { type: "json" };
import type { SessionUser } from "../../auth";
import { listExplorableConnections } from "../connection/service";
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  updateDashboard,
} from "../dashboard/service";

const dashboardId = z
  .uuid({ message: "There's no such dashboard" })
  .describe("The dashboard's id, from list_dashboards");

// What each dashboard tool says about the fields it takes, so a client fills them in right.
const dashboardFields =
  "`scope` is `personal` (only you see it) or `global` (everyone signed in; only editors and " +
  "admins can share one). `refreshMinutes` is how often it runs its queries again while it's " +
  "open: 3, 5, 10, 15, 30 or 60, or null for only when asked. `items` is what's on it, first " +
  "one first: each a saved query, `{ savedQueryId }`, or a title over the queries after it, " +
  "`{ title }`; each query at most once, 50 items at most.";

// A tool's answer: as JSON text for clients that read only that, and as structured content.
function answer<T extends Record<string, unknown>>(result: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: result,
  };
}

/**
 * Builds pg_select1's MCP server for one signed-in user, with the tools an AI client can call on
 * their behalf. Each tool sees only what `user` could see in the web app, and changes only what
 * they could change there, since it calls the same services; a service's error comes back to the
 * client as the tool's error, with its message.
 *
 * A server is built per request and thrown away after it: the endpoint is stateless, so nothing
 * about a client is kept between its calls.
 */
export function createMcpServer(user: SessionUser): McpServer {
  const server = new McpServer({ name: "pg_select1", version: packageJson.version });

  server.registerTool(
    "list_connections",
    {
      title: "List connections",
      description:
        "Lists the PostgreSQL databases (connections) in pg_select1 that you can explore, by id and name.",
      outputSchema: explorableConnectionList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => answer({ connections: await listExplorableConnections(user) }),
  );

  server.registerTool(
    "list_dashboards",
    {
      title: "List dashboards",
      description:
        "Lists the dashboards in pg_select1 that you see, by name: every global one and your " +
        "personal ones, each with how many queries are on it and whether you can change it.",
      outputSchema: dashboardList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => answer({ dashboards: await listDashboards(user) }),
  );

  server.registerTool(
    "get_dashboard",
    {
      title: "Get dashboard",
      description:
        "Answers one dashboard with what's on it, in order: saved queries, with their SQL, and " +
        "titles. A query's `savedQuery` is null when it's someone else's personal query.",
      inputSchema: z.object({ id: dashboardId }),
      outputSchema: dashboard,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => answer(await getDashboard(id, user)),
  );

  server.registerTool(
    "create_dashboard",
    {
      title: "Create dashboard",
      description: `Makes a dashboard, personal unless \`scope\` says global. ${dashboardFields}`,
      inputSchema: createDashboardRequest,
      outputSchema: dashboard,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) => answer(await createDashboard(input, user)),
  );

  server.registerTool(
    "update_dashboard",
    {
      title: "Update dashboard",
      description:
        "Changes the fields given of a dashboard you can change. `items`, when given, replaces " +
        "everything on it, so send the whole list, from get_dashboard, to add, remove or move " +
        "one. A null or blank `description` removes it. Only its owner can change its `scope`. " +
        dashboardFields,
      inputSchema: updateDashboardRequest.extend({ id: dashboardId }),
      outputSchema: dashboard,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, ...changes }) => answer(await updateDashboard(id, changes, user)),
  );

  server.registerTool(
    "delete_dashboard",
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
      return answer({ deleted: id });
    },
  );

  return server;
}
