import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { type Endpoint, MAX_BODY_BYTES } from "../../endpoint";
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
    handler: async (c, user) => {
      const server = createMcpServer(user);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: MAX_BODY_BYTES,
      });
      await server.connect(transport);
      // With JSON answers, the response is whole by the time it's handed back, so the server
      // has nothing left to send.
      try {
        return await transport.handleRequest(c.req.raw);
      } finally {
        await server.close();
      }
    },
  },
  ...(["get", "delete"] as const).map((method): Endpoint => ({
    method,
    path: "/api/mcp",
    access: "public",
    handler: (c) => c.json({ error: "Method not allowed" }, 405, { allow: "POST" }),
  })),
];
