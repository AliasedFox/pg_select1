import {
  tableStructure,
  TABLE_PAGE_SIZE,
  targetSchemaList,
  targetTablePage,
} from "@pg_select1/shared";
import { z } from "zod";

import { checkFdw } from "../../fdw";
import { type McpTools, register, tool } from "../../mcp";
import { findTables, listSchemas } from "./catalog";
import { describeTable } from "./service";

const databaseId = z
  .uuid({ message: "There's no such database" })
  .describe(`The database's id, from ${tool.listDatabases}`);

// What the tools that answer from the catalog in memory say about it.
const fromCatalog =
  "It answers from what pg_select1 last read of the database, every 15 minutes unless an " +
  `admin changes it, so a table made since isn't there yet; ${tool.describeTable} reads it now.`;

/**
 * Registers the MCP tools that read a database's schemas, tables and how one is made, to write
 * SQL on it, and the one that says whether fdw queries work.
 */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listSchemas,
    {
      title: "List schemas",
      description:
        "Lists the schemas in a database that have tables, outside Postgres's " +
        "own, by name, each with how many tables, views and the like it has. It's short " +
        "however big the database is: start here to see where its tables are before " +
        `${tool.listTables}. ${fromCatalog}`,
      inputSchema: z.object({ databaseId }),
      outputSchema: targetSchemaList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ databaseId: id }) => listSchemas(id, user),
  );

  register(
    server,
    tool.listTables,
    {
      title: "List tables",
      description:
        "Lists the tables, views, materialized views, partitioned and foreign tables in a " +
        "database, by schema then name, a page at a time: " +
        `those from \`from\` to before \`to\`, counting from 0, at most ${TABLE_PAGE_SIZE}. ` +
        "`total` is how many there are, or match `search`, and `fetched` how many came back; " +
        "ask for the next page from where this one ended while there are more. `search` " +
        "keeps the tables whose name holds it, ignoring case, as it's written: `bill` finds " +
        "`accounting_billing`, with no wildcards or fuzzy matching. Partitions, whose parent " +
        `holds their rows, and Postgres's own schemas are left out. ${tool.describeTable} ` +
        `answers a table's columns. ${fromCatalog}`,
      inputSchema: z
        .object({
          databaseId,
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
    ({ databaseId: id, ...page }) => findTables(id, user, page),
  );

  register(
    server,
    tool.describeTable,
    {
      title: "Describe table",
      description:
        `Answers how a table, view or the like from ${tool.listTables} is made, to write SQL ` +
        "on it: its columns, with their types, whether they take nulls and whether they're in " +
        "the primary key; its constraints, foreign keys to join on among them; its indexes and " +
        "triggers; the foreign keys of other tables that refer to it; a view's definition; " +
        "Postgres's estimate of its rows; and its comments.",
      inputSchema: z.object({
        databaseId,
        schema: z.string().min(1, "Name a schema").describe("Its schema, like `public`"),
        table: z.string().min(1, "Name a table").describe("Its name, without its schema"),
      }),
      outputSchema: tableStructure,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ databaseId: id, schema, table }) => describeTable(id, schema, table, user),
  );

  register(
    server,
    tool.checkFdw,
    {
      title: "Check fdw",
      description:
        "Answers whether fdw queries, which run on every database at once, work here; when " +
        "they don't, `reason` says what's missing, and a query runs on one database only. " +
        `In an fdw query's SQL, a database's table \`<schema>.<table>\`, from ${tool.listTables} ` +
        `and ${tool.describeTable} on that database, is \`<database>__<schema>.<table>\`, by ` +
        `the database's name from ${tool.listDatabases}, like \`shop__public.orders\`, so one ` +
        "query can join tables of different databases. A database without a password, or " +
        "whose database can't be read, has no tables there.",
      outputSchema: z.object({ available: z.boolean(), reason: z.string().optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const status = await checkFdw();
      return status.ok ? { available: true } : { available: false, reason: status.error };
    },
  );
};
