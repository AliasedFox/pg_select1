import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  checkFdwHasNoConnection,
  checkSavedQueryPlace,
  createDashboardRequest,
  dashboard,
  dashboardList,
  explorableConnectionList,
  queryResult,
  runQueryRequest,
  savedQuery,
  savedQueryChanges,
  savedQueryFields,
  savedQueryList,
  tableStructure,
  TABLE_PAGE_SIZE,
  targetSchemaList,
  targetTablePage,
  updateDashboardRequest,
} from "@pg_select1/shared";
import { z } from "zod";

import packageJson from "../../../package.json" with { type: "json" };
import type { SessionUser } from "../../auth";
import { checkFdw } from "../../fdw";
import { listExplorableConnections } from "../connection/service";
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  updateDashboard,
} from "../dashboard/service";
import { findTables, listSchemas } from "../explore/catalog";
import { describeTable } from "../explore/service";
import {
  createSavedQuery,
  getSavedQuery,
  listSavedQueries,
  runSavedQuery,
  updateSavedQuery,
} from "../query/service";

const connectionId = z
  .uuid({ message: "There's no such connection" })
  .describe("The connection's id, from list_connections");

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

// How to write a saved query's SQL and check it, for the tools that save it.
const savedQueryCheck =
  "Write its SQL from what's there: list_schemas, list_tables and describe_table for a " +
  "connection's schemas, tables and their columns, and with `fdw`, check_fdw first. Then " +
  "check it: " +
  "run_saved_query runs it, read-only, and answers its columns, their types and its first " +
  "rows, or why it failed. Fix it with update_saved_query until it runs, its columns are the " +
  "ones `display` needs in their order, and its rows are what was asked for.";

// What the tools that answer from the catalog in memory say about it.
const fromCatalog =
  "It answers from what pg_select1 last read of the database, every 15 minutes unless an " +
  "admin changes it, so a table made since isn't there yet; describe_table reads it now.";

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
      inputSchema: createDashboardRequest.omit({ folderId: true }),
      outputSchema: dashboard,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    // Folders are for the web app, so a dashboard made here starts at the top.
    async (input) => answer(await createDashboard({ ...input, folderId: null }, user)),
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
      inputSchema: updateDashboardRequest.omit({ folderId: true }).extend({ id: dashboardId }),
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
        "isn't run, so one that fails is saved as it is. " +
        `${savedQueryCheck} ${savedQueryFieldsHelp}`,
      // Personal only: sharing one with everyone is for the user to do, in the web app.
      inputSchema: checkSavedQueryPlace(savedQueryFields.omit({ scope: true })),
      outputSchema: savedQuery,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input) =>
      answer(await createSavedQuery({ ...input, scope: "personal", folderId: null }, user)),
  );

  server.registerTool(
    "update_saved_query",
    {
      title: "Update saved query",
      description:
        "Changes the fields given of a saved query you can change, but not who sees it, which " +
        "is for the web app. A null or blank `description` removes it. Setting `fdw` takes it " +
        "off its connection; unsetting it takes a `connectionId`. After changing its SQL, where " +
        "it runs or its `display`, check it again with run_saved_query. " +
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

  server.registerTool(
    "run_saved_query",
    {
      title: "Run saved query",
      description:
        "Runs a saved query you see where it's saved to run, as the web app does, to check it " +
        "after create_saved_query or update_saved_query: in a READ ONLY transaction that's " +
        "rolled back, with a statement timeout. Answers its columns, with their types, and up " +
        "to `rowCap` of its rows after the first `offset`, each value as Postgres prints it, " +
        "with `truncated` saying there are more; or, when it fails, Postgres's error. Only " +
        "saved queries run: save the SQL first.",
      inputSchema: z.object({
        id: savedQueryId,
        offset: runQueryRequest.shape.offset.describe(
          "How many of its rows to skip; 0 if not given",
        ),
      }),
      outputSchema: queryResult,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id, offset }) => answer(await runSavedQuery(id, user, offset)),
  );

  server.registerTool(
    "list_schemas",
    {
      title: "List schemas",
      description:
        "Lists the schemas in a connection's database that have tables, outside Postgres's " +
        "own, by name, each with how many tables, views and the like it has. It's short " +
        "however big the database is: start here to see where its tables are before " +
        `list_tables. ${fromCatalog}`,
      inputSchema: z.object({ connectionId }),
      outputSchema: targetSchemaList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ connectionId: id }) => answer(await listSchemas(id, user)),
  );

  server.registerTool(
    "list_tables",
    {
      title: "List tables",
      description:
        "Lists the tables, views, materialized views, partitioned and foreign tables in a " +
        "connection's database, by schema then name, a page at a time: " +
        `those from \`from\` to before \`to\`, counting from 0, at most ${TABLE_PAGE_SIZE}. ` +
        "`total` is how many there are, or match `search`, and `fetched` how many came back; " +
        "ask for the next page from where this one ended while there are more. `search` " +
        "keeps the tables whose name holds it, ignoring case, as it's written: `bill` finds " +
        "`accounting_billing`, with no wildcards or fuzzy matching. Partitions, whose parent " +
        "holds their rows, and Postgres's own schemas are left out. describe_table answers a " +
        `table's columns. ${fromCatalog}`,
      inputSchema: z
        .object({
          connectionId,
          search: z
            .string()
            .trim()
            .optional()
            .describe("Part of a table's name to look for, ignoring case"),
          from: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe("The position of the first table to answer, from 0; 0 if not given"),
          to: z
            .number()
            .int()
            .min(1)
            .optional()
            .describe(
              `The position after the last table to answer; \`from\` + ${TABLE_PAGE_SIZE} ` +
                "if not given, and never more",
            ),
        })
        .refine(({ from = 0, to }) => to === undefined || to > from, {
          message: "`to` comes after `from`",
          path: ["to"],
        }),
      outputSchema: targetTablePage,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ connectionId: id, ...page }) => answer(await findTables(id, user, page)),
  );

  server.registerTool(
    "describe_table",
    {
      title: "Describe table",
      description:
        "Answers how a table, view or the like from list_tables is made, to write SQL on it: " +
        "its columns, with their types, whether they take nulls and whether they're in the " +
        "primary key; its constraints, foreign keys to join on among them; its indexes and " +
        "triggers; the foreign keys of other tables that refer to it; a view's definition; " +
        "Postgres's estimate of its rows; and its comments.",
      inputSchema: z.object({
        connectionId,
        schema: z.string().min(1, "Name a schema").describe("Its schema, like `public`"),
        table: z.string().min(1, "Name a table").describe("Its name, without its schema"),
      }),
      outputSchema: tableStructure,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ connectionId: id, schema, table }) =>
      answer(await describeTable(id, schema, table, user)),
  );

  server.registerTool(
    "check_fdw",
    {
      title: "Check fdw",
      description:
        "Answers whether fdw queries, which run on every connection at once, work here; when " +
        "they don't, `reason` says what's missing, and a query runs on one connection only. " +
        "In an fdw query's SQL, a connection's table `<schema>.<table>`, from list_tables and " +
        "describe_table on that connection, is `<connection>__<schema>.<table>`, by the " +
        "connection's name from list_connections, like `shop__public.orders`, so one query " +
        "can join tables of different connections. A connection without a password, or whose " +
        "database can't be read, has no tables there.",
      outputSchema: z.object({ available: z.boolean(), reason: z.string().optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const status = await checkFdw();
      return answer(status.ok ? { available: true } : { available: false, reason: status.error });
    },
  );

  return server;
}
