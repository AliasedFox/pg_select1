import {
  checkFdwHasNoDatabase,
  checkSavedQueryPlace,
  queryResult,
  runQueryRequest,
  savedQuery,
  savedQueryChanges,
  savedQueryFields,
} from "@pg_select1/shared";
import { z } from "zod";

import { type McpTools, register, tool } from "../../mcp";
import { folderPath, folderPaths, folderToPutIn, located, withFolder } from "../folder/mcp";
import { listFolders } from "../folder/service";
import {
  createSavedQuery,
  getSavedQuery,
  listSavedQueries,
  runSavedQuery,
  updateSavedQuery,
} from "./service";

const savedQueryId = z
  .uuid({ message: "There's no such saved query" })
  .describe(`The saved query's id, from ${tool.listSavedQueries}`);

const locatedSavedQuery = savedQuery.extend({ folderPath });

// What each saved query tool says about the fields it takes, so a client fills them in right.
const savedQueryFieldsHelp =
  `\`sql\` is one PostgreSQL statement. It runs on \`databaseId\`, from ${tool.listDatabases}, ` +
  "or, with `fdw` set and no `databaseId`, on every database at once through postgres_fdw, " +
  "on foreign tables named `<database>__<schema>.<table>`. `display` is how its result is " +
  'shown: `{ type: "table" }`, `{ type: "number" }` for the first row\'s first column, or ' +
  '`{ type: "chart", kind }` with `kind` `bar`, `line`, `area` or `pie`: its first column ' +
  "along the bottom, or a pie's slices, and the columns of numbers after it the values, a " +
  "series each, unless a column of names comes second to split them into series.";

// How to write a saved query's SQL and check it, for the tools that save it.
const savedQueryCheck =
  `Write its SQL from what's there: ${tool.listSchemas}, ${tool.listTables} and ` +
  `${tool.describeTable} for a database's schemas, tables and their columns, and with \`fdw\`, ` +
  `${tool.checkFdw} first. Then check it: ` +
  `${tool.runSavedQuery} runs it, read-only, and answers its columns, their types and its ` +
  `first rows, or why it failed. Fix it with ${tool.updateSavedQuery} until it runs, its ` +
  "columns are the ones `display` needs in their order, and its rows are what was asked for.";

/** Registers the MCP tools that list, get, save, change and run saved queries. */
export const tools: McpTools = (server, user) => {
  register(
    server,
    tool.listSavedQueries,
    {
      title: "List saved queries",
      description:
        "Lists the saved queries in pg_select1 that you see, by name: every public one and your " +
        "private ones, each with its SQL, where it runs, the folder it's in and whether you " +
        "can change it.",
      outputSchema: z.object({ savedQueries: z.array(locatedSavedQuery) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const [queries, folders] = await Promise.all([listSavedQueries(user), listFolders(user)]);
      const paths = folderPaths(folders);
      return { savedQueries: queries.map((q) => located(q, paths)) };
    },
  );

  register(
    server,
    tool.getSavedQuery,
    {
      title: "Get saved query",
      description:
        "Answers one saved query: its SQL, where it runs, how its result is shown, who sees " +
        "it and the folder it's in.",
      inputSchema: z.object({ id: savedQueryId }),
      outputSchema: locatedSavedQuery,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => withFolder(getSavedQuery(id, user), user),
  );

  register(
    server,
    tool.createSavedQuery,
    {
      title: "Create saved query",
      description:
        "Saves a query, private: only you see it, until you share it from the web app. It " +
        "isn't run, so one that fails is saved as it is. `folderId` puts it in one of your " +
        "private folders of queries. " +
        `${savedQueryCheck} ${savedQueryFieldsHelp}`,
      // Private only: sharing one with everyone is for the user to do, in the web app.
      inputSchema: checkSavedQueryPlace(
        savedQueryFields.omit({ scope: true }).extend({ folderId: folderToPutIn.default(null) }),
      ),
      outputSchema: locatedSavedQuery,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    (input) => withFolder(createSavedQuery({ ...input, scope: "private" }, user), user),
  );

  register(
    server,
    tool.updateSavedQuery,
    {
      title: "Update saved query",
      description:
        "Changes the fields given of a saved query you can change, but not who sees it, which " +
        "is for the web app. A null or blank `description` removes it. Where it runs, `fdw` " +
        "and `databaseId`, stays as it was saved: to run it elsewhere, create a new query. " +
        "Only one whose database was deleted takes a `databaseId`, or `fdw`. After changing " +
        `its SQL or its \`display\`, check it again with ${tool.runSavedQuery}. \`folderId\` ` +
        "moves it into a folder of queries of its scope, or to the top with null. " +
        savedQueryFieldsHelp,
      inputSchema: checkFdwHasNoDatabase(
        savedQueryChanges
          .omit({ scope: true })
          .extend({ id: savedQueryId, folderId: folderToPutIn.optional() }),
      ),
      outputSchema: locatedSavedQuery,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ id, ...changes }) => withFolder(updateSavedQuery(id, changes, user), user),
  );

  register(
    server,
    tool.runSavedQuery,
    {
      title: "Run saved query",
      description:
        "Runs a saved query you see where it's saved to run, as the web app does, to check it " +
        `after ${tool.createSavedQuery} or ${tool.updateSavedQuery}: in a READ ONLY transaction ` +
        "that's rolled back, with a statement timeout. Answers its columns, with their types, " +
        "and up to `rowCap` of its rows after the first `offset`, each value as Postgres " +
        "prints it, with `truncated` saying there are more; or, when it fails, Postgres's " +
        "error. Only saved queries run: save the SQL first.",
      inputSchema: z.object({
        id: savedQueryId,
        offset: runQueryRequest.shape.offset.describe(
          "How many of its rows to skip; 0 if not given",
        ),
      }),
      outputSchema: queryResult,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id, offset }) => runSavedQuery(id, user, offset),
  );
};
