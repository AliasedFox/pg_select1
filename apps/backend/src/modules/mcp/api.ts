import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import type { Endpoint } from "../../endpoint";
import { createMcpServer } from "./server";

/**
 * pg_select1's MCP server over Streamable HTTP, at `POST /api/mcp`, for someone signed in: an AI
 * client sends it JSON-RPC messages with the user's session cookie and gets answers as JSON.
 *
 * It's stateless, with no MCP session, so there's no stream to open with `GET` or end with
 * `DELETE`; those get a 405, as the spec says a server without them answers.
 */
export const endpoints: Endpoint[] = [
  {
    method: "post",
    path: "/api/mcp",
    access: "user",
    handler: async (req, res, user) => {
      const server = createMcpServer(user);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      // `express.json()` has already read the body, so it's handed over parsed.
      await transport.handleRequest(req, res, req.body);
    },
  },
  ...(["get", "delete"] as const).map((method): Endpoint => ({
    method,
    path: "/api/mcp",
    access: "public",
    handler: (_req, res) => {
      res.status(405).set("allow", "POST").json({ error: "Method not allowed" });
    },
  })),
];
