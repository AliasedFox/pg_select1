import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import packageJson from "../../../package.json" with { type: "json" };
import type { SessionUser } from "../../auth";
import type { McpTools } from "../../mcp";
import { tools as alert } from "../alert/mcp";
import { tools as dashboard } from "../dashboard/mcp";
import { tools as database } from "../database/mcp";
import { tools as explore } from "../explore/mcp";
import { tools as folder } from "../folder/mcp";
import { tools as query } from "../query/mcp";

// Every module's tools, in the order a client lists them. They're here rather than in
// `modules/index.ts`, which imports this module's endpoints, so the two don't import each other.
const modules: McpTools[] = [database, dashboard, alert, folder, query, explore];

/**
 * Builds pg_select1's MCP server for one signed-in user, with every module's tools an AI client
 * can call on their behalf. Each tool sees only what `user` could see in the web app, and changes
 * only what they could change there, since it calls the same services; a service's error comes
 * back to the client as the tool's error, with its message.
 *
 * A server is built per request and thrown away after it: the endpoint is stateless, so nothing
 * about a client is kept between its calls.
 */
export function createMcpServer(user: SessionUser): McpServer {
  const server = new McpServer({ name: "pg_select1", version: packageJson.version });
  for (const tools of modules) tools(server, user);
  return server;
}
