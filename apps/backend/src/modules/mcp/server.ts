import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  checkFdwHasNoConnection,
  checkSavedQueryPlace,
  createDashboardRequest,
  dashboard,
  dashboardList,
  explorableConnectionList,
  savedQuery,
  savedQueryChanges,
  savedQueryFields,
  savedQueryList,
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
import {
  createSavedQuery,
  getSavedQuery,
  listSavedQueries,
  updateSavedQuery,
} from "../query/service";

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

const savedQueryId = z
  .uuid({ message: "There's no such saved query" })
  .describe("The saved query's id, from list_saved_queries");

// What each saved query tool says about the fields it takes, so a client fills them in right.
const savedQueryFieldsHelp =
  "`sql` is one PostgreSQL statement. It runs on `connectionId`, from list_connections, or, " +
  "with `fdw` set and no `connectionId`, on every connection at once through postgres_fdw, " +
  "on foreign tables named `<connection>__<schema>.<table>`. `display` is how its result is " +
  'shown: `{ type: "table" }`, `{ type: "number" }` for the first row\'s first column, or ' +
  '`{ type: "chart", kind }` with `kind` `bar`, `line`, `area` or `pie`: its first column ' +
  "along the bottom, or a pie's slices, and the columns of numbers after it the values, a " +
  "series each, unless a column of names comes second to split them into series.";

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

  server.registerTool(
    "list_saved_queries",
    {
      title: "List saved queries",
      description:
        "Lists the saved queries in pg_select1 that you see, by name: every global one and your " +
        "personal ones, each with its SQL, where it runs and whether you can change it.",
      outputSchema: savedQueryList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => answer({ savedQueries: await listSavedQueries(user) }),
  );

  server.registerTool(
    "get_saved_query",
    {
      title: "Get saved query",
      description:
        "Answers one saved query: its SQL, where it runs, how its result is shown and who sees it.",
      inputSchema: z.object({ id: savedQueryId }),
      outputSchema: savedQuery,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => answer(await getSavedQuery(id, user)),
  );

  server.registerTool(
    "create_saved_query",
    {
      title: "Create saved query",
      description:
        "Saves a query, personal: only you see it, until you share it from the web app. It " +
        `isn't run, so one that fails is saved as it is. ${savedQueryFieldsHelp}`,
      // Personal only: sharing one with everyone is for the user to do, in the web app.
      inputSchema: checkSavedQueryPlace(savedQueryFields.omit({ scope: true })),
      outputSchema: savedQuery,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) => answer(await createSavedQuery({ ...input, scope: "personal" }, user)),
  );

  server.registerTool(
    "update_saved_query",
    {
      title: "Update saved query",
      description:
        "Changes the fields given of a saved query you can change, but not who sees it, which " +
        "is for the web app. A null or blank `description` removes it. Setting `fdw` takes it " +
        "off its connection; unsetting it takes a `connectionId`. " +
        savedQueryFieldsHelp,
      inputSchema: checkFdwHasNoConnection(
        savedQueryChanges.omit({ scope: true }).extend({ id: savedQueryId }),
      ),
      outputSchema: savedQuery,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id, ...changes }) => answer(await updateSavedQuery(id, changes, user)),
  );

  return server;
}
