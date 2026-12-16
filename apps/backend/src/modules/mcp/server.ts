import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { explorableConnectionList } from "@pg_select1/shared";

import packageJson from "../../../package.json" with { type: "json" };
import type { SessionUser } from "../../auth";
import { listExplorableConnections } from "../connection/service";

/**
 * Builds pg_select1's MCP server for one signed-in user, with the tools an AI client can call on
 * their behalf. Each tool sees only what `user` could see in the web app.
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
    async () => {
      const result = { connections: await listExplorableConnections(user) };
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );

  return server;
}
