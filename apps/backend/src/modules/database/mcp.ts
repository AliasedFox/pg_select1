import { explorableDatabaseList } from "@pg_select1/shared";

import { type McpTools, register, tool } from "../../mcp";
import { listExplorableDatabases } from "./service";

/** Registers the MCP tool that lists the databases the user can explore. */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listDatabases,
    {
      title: "List databases",
      description:
        "Lists the PostgreSQL databases in pg_select1 that you can explore, by id and name.",
      outputSchema: explorableDatabaseList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ databases: await listExplorableDatabases(user) }),
  );
};
