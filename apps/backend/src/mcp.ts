import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";

import type { SessionUser } from "./auth";

/**
 * The name of every MCP tool, which the modules register theirs by and their descriptions name
 * each other's by, so a tool that's renamed is renamed everywhere and one misspelled doesn't
 * typecheck. They're here rather than in each module since the descriptions point both ways: the
 * folder tools name the saved query, dashboard and alert tools, and those name the folder tools.
 */
export const tool = {
  listAlerts: "list_alerts",
  getAlert: "get_alert",
  createAlert: "create_alert",
  updateAlert: "update_alert",
  deleteAlert: "delete_alert",
  listAlertEvents: "list_alert_events",
  listDatabases: "list_databases",
  listDashboards: "list_dashboards",
  getDashboard: "get_dashboard",
  createDashboard: "create_dashboard",
  updateDashboard: "update_dashboard",
  deleteDashboard: "delete_dashboard",
  listFolders: "list_folders",
  createFolder: "create_folder",
  updateFolder: "update_folder",
  deleteFolder: "delete_folder",
  listSavedQueries: "list_saved_queries",
  getSavedQuery: "get_saved_query",
  createSavedQuery: "create_saved_query",
  updateSavedQuery: "update_saved_query",
  runSavedQuery: "run_saved_query",
  listSchemas: "list_schemas",
  listTables: "list_tables",
  describeTable: "describe_table",
  checkFdw: "check_fdw",
} as const;

/** One of the MCP tools' names, from {@link tool}. */
export type ToolName = (typeof tool)[keyof typeof tool];

/**
 * Registers a module's MCP tools on a server built for one signed-in user, with
 * {@link register}. Each tool sees only what `user` could see in the web app.
 */
export type McpTools = (server: McpServer, user: SessionUser) => void;

/** What a tool says about itself to a client: what it's for, what it takes and answers. */
interface ToolConfig<Input extends z.ZodType | undefined> {
  title: string;
  description: string;
  inputSchema?: Input;
  outputSchema: z.ZodType;
  annotations: ToolAnnotations;
}

// A tool's answer: as JSON text for clients that read only that, and as structured content.
function answer(result: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: result,
  };
}

/**
 * Registers a tool on `server` under one of the names in {@link tool}, answering what `handler`
 * resolves to both as JSON text and as structured content. When `handler` throws, the client
 * gets the tool's error with its message, so a service's error reaches it as it is.
 */
export function register<Input extends z.ZodType | undefined = undefined>(
  server: McpServer,
  name: ToolName,
  config: ToolConfig<Input>,
  handler: (
    input: Input extends z.ZodType ? z.output<Input> : undefined,
  ) => Promise<Record<string, unknown>>,
): void {
  // With an input schema, the SDK hands the callback the input it parsed, then the request's
  // context; without one, only the context.
  const callback = async (...args: unknown[]) => {
    const input = config.inputSchema === undefined ? undefined : args[0];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the SDK parsed it with `inputSchema`, so it's its output
    return answer(await handler(input as Parameters<typeof handler>[0]));
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript can't pick the SDK's callback type for a generic schema; `callback` takes either
  server.registerTool(name, config, callback as ToolCallback<Input>);
}
