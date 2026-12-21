import { z } from "zod";

/** What `GET /health` answers: whether pg_select1 is up and can reach its own database. */
export const healthResponse = z.object({
  status: z.enum(["ok", "error"]),
  version: z.string(),
  database: z.object({
    ok: z.boolean(),
    latencyMs: z.number().nullable(),
  }),
  time: z.iso.datetime(),
});

/** The body of a `GET /health` response, as {@link healthResponse} parses it. */
export type HealthResponse = z.infer<typeof healthResponse>;

/** What an API error answers: a message to show. */
export const errorResponse = z.object({ error: z.string() });

/** The body of an API error, as {@link errorResponse} parses it. */
export type ErrorResponse = z.infer<typeof errorResponse>;

/**
 * What a user may do in pg_select1: an admin manages users and databases, an editor also
 * shares saved queries with everyone, and a viewer saves queries only for themselves.
 */
export const role = z.enum(["admin", "editor", "viewer"]);

/** One of the {@link role}s. */
export type Role = z.infer<typeof role>;

/** Every role, most powerful first, for pickers and labels. */
export const roles: readonly Role[] = role.options;

/** Light or dark for a user's pages: the system's (the default), or light or dark whatever it says. */
export const theme = z.enum(["system", "light", "dark"]);

/** One of the {@link theme}s. */
export type Theme = z.infer<typeof theme>;

/** Who's signed in, as `GET /api/me` answers, with the theme they picked. */
export const me = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role,
  theme,
});

/** The signed-in user, as {@link me} parses it. */
export type Me = z.infer<typeof me>;

/** The fewest characters a password can have, which Better Auth enforces too. */
export const MIN_PASSWORD_LENGTH = 12;

// A user's name, as an admin or they themselves give it.
const userName = z.string().trim().min(1, "Give a name").max(200);

/** The body of `PATCH /api/me`: the signed-in user's new name or theme. Their email and role stay. */
export const updateMeRequest = z.object({ name: userName.optional(), theme: theme.optional() });

/** A change to the signed-in user, as {@link updateMeRequest} parses it. */
export type UpdateMeRequest = z.infer<typeof updateMeRequest>;

/**
 * A user as an admin sees them in `GET /api/users`. `invited` means they haven't set a password
 * from their invite link yet.
 */
export const user = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role,
  status: z.enum(["invited", "active"]),
  createdAt: z.iso.datetime(),
});

/** A user, as {@link user} parses it. */
export type User = z.infer<typeof user>;

/** What `GET /api/users` answers: every user, oldest first. */
export const userList = z.object({ users: z.array(user) });

/** The body of `POST /api/users`: who to invite and with what role. */
export const inviteUserRequest = z.object({
  email: z.email().trim().toLowerCase(),
  name: userName,
  role,
});

/** An invite, as {@link inviteUserRequest} parses it. */
export type InviteUserRequest = z.infer<typeof inviteUserRequest>;

/** The body of `PATCH /api/users/:id`: the fields to change. */
export const updateUserRequest = z.object({
  name: userName.optional(),
  role: role.optional(),
});

/** A change to a user, as {@link updateUserRequest} parses it. */
export type UpdateUserRequest = z.infer<typeof updateUserRequest>;

/**
 * A link that lets a user set their password, valid until `expiresAt`. pg_select1 doesn't send
 * email, so the admin passes it on.
 */
export const setPasswordLink = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});

/** A set-password link, as {@link setPasswordLink} parses it. */
export type SetPasswordLink = z.infer<typeof setPasswordLink>;

/** What `POST /api/users` answers: the invited user and the link to send them. */
export const inviteUserResponse = z.object({ user, link: setPasswordLink });

/** The body of a `POST /api/users` response, as {@link inviteUserResponse} parses it. */
export type InviteUserResponse = z.infer<typeof inviteUserResponse>;

/**
 * How pg_select1 uses TLS to reach a database, like libpq's `sslmode`: not at all,
 * encrypted without checking the server's certificate, or encrypted with the certificate checked
 * against the host name.
 */
export const sslMode = z.enum(["disable", "require", "verify-full"]);

/** One of the {@link sslMode}s. */
export type SslMode = z.infer<typeof sslMode>;

/** Every SSL mode, least strict first, for pickers. */
export const sslModes: readonly SslMode[] = sslMode.options;

/**
 * A database's name: the prefix of what pg_select1 creates for it in its own database when it's
 * queried across databases, and of the schemas people write then (`docs/queries.md`). Hence
 * Postgres's rules for names, minus `pg_`, which it reserves, and `__`, which separates a
 * database's name from a schema's.
 */
export const databaseName = z
  .string()
  .trim()
  .min(1, "A database needs a name")
  .max(40, "Use at most 40 characters")
  .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, digits and _, starting with a letter")
  .refine((name) => !name.includes("__"), "Don't use __ in a name")
  .refine((name) => !name.startsWith("pg_"), "Postgres reserves names that start with pg_");

/**
 * A database as an admin sees it in `GET /api/databases`: where it is and who it
 * connects as, but never its password, only whether it has one. `fdwHostOverride` and
 * `fdwPortOverride` are usually `null`: they override `host` and `port` for fdw queries only, when
 * pg_select1's database server, which makes their connections, reaches the database at another
 * address than the API does, such as a Docker service name.
 */
export const database = z.object({
  id: z.string(),
  name: z.string(),
  host: z.string(),
  port: z.number().int(),
  fdwHostOverride: z.string().nullable(),
  fdwPortOverride: z.number().int().nullable(),
  dbname: z.string(),
  username: z.string(),
  hasPassword: z.boolean(),
  sslMode,
  visible: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** A database, as {@link database} parses it. */
export type Database = z.infer<typeof database>;

/** What `GET /api/databases` answers: every database, by name. */
export const databaseList = z.object({ databases: z.array(database) });

// Where a database is and who to connect as: what a test needs, and a database besides its name.
const target = {
  host: z.string().trim().min(1, "A database needs a host").max(255),
  port: z.number().int().min(1).max(65_535),
  dbname: z.string().trim().min(1, "A database needs a database name").max(63),
  username: z.string().trim().min(1, "A database needs a user").max(63),
  sslMode,
};

// The overrides of a database's host and port for fdw queries. A blank one is none, so a form's
// empty field can be sent as it is.
const fdwAddress = {
  fdwHostOverride: z
    .string()
    .trim()
    .max(255)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value)),
  fdwPortOverride: z.number().int().min(1).max(65_535).nullable().optional(),
};

// A blank password is no password, so a form's empty field can be sent as it is.
const password = z
  .string()
  .max(1000)
  .optional()
  .transform((value) => (value === "" ? undefined : value));

/**
 * The body of `POST /api/databases`. A database is hidden unless `visible` says otherwise:
 * only admins can use it until then.
 */
export const createDatabaseRequest = z.object({
  name: databaseName,
  ...target,
  ...fdwAddress,
  password,
  visible: z.boolean().default(false),
});

/** A new database, as {@link createDatabaseRequest} parses it. */
export type CreateDatabaseRequest = z.input<typeof createDatabaseRequest>;

/**
 * The body of `PATCH /api/databases/:id`: the fields to change. A missing or blank `password`
 * keeps the saved one, and a blank or `null` `fdwHostOverride` or `fdwPortOverride` removes that
 * override.
 */
export const updateDatabaseRequest = z.object({
  name: databaseName.optional(),
  host: target.host.optional(),
  port: target.port.optional(),
  ...fdwAddress,
  dbname: target.dbname.optional(),
  username: target.username.optional(),
  sslMode: sslMode.optional(),
  password,
  visible: z.boolean().optional(),
});

/** A change to a database, as {@link updateDatabaseRequest} parses it. */
export type UpdateDatabaseRequest = z.input<typeof updateDatabaseRequest>;

/**
 * The body of `POST /api/databases/test`: a database to try connecting to, as a form has it
 * before it's saved. Without a `password`, `databaseId`'s saved one is used, so editing a
 * database can test it without typing the password again.
 */
export const testDatabaseRequest = z.object({
  ...target,
  password,
  databaseId: z.uuid().optional(),
});

/** A database to test, as {@link testDatabaseRequest} parses it. */
export type TestDatabaseRequest = z.input<typeof testDatabaseRequest>;

/**
 * What testing a connection answers: the server's version and how long connecting and asking
 * for it took, or why it failed.
 */
export const testConnectionResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), serverVersion: z.string(), latencyMs: z.number() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

/** The result of testing a connection, as {@link testConnectionResult} parses it. */
export type TestConnectionResult = z.infer<typeof testConnectionResult>;

/**
 * A database as anyone signed in sees it to explore: only its name. Admins see every
 * database, everyone else only the visible ones.
 */
export const explorableDatabase = z.object({ id: z.string(), name: z.string() });

/** A database to explore, as {@link explorableDatabase} parses it. */
export type ExplorableDatabase = z.infer<typeof explorableDatabase>;

/** What `GET /api/explore/databases` answers: the databases the caller can explore, by name. */
export const explorableDatabaseList = z.object({
  databases: z.array(explorableDatabase),
});

/** The kinds of relation the explorer lists, as `pg_class.relkind` names them. */
export const tableKind = z.enum([
  "table",
  "view",
  "materialized view",
  "partitioned table",
  "foreign table",
]);

/** One of the {@link tableKind}s. */
export type TableKind = z.infer<typeof tableKind>;

/** A table, view or the like in a target database, by schema and name. */
export const targetTable = z.object({ schema: z.string(), name: z.string(), kind: tableKind });

/** A table in a target database, as {@link targetTable} parses it. */
export type TargetTable = z.infer<typeof targetTable>;

/**
 * A function in a target database, by schema and name, with its arguments as
 * `pg_get_function_identity_arguments` writes them, like `a integer, b text`, which tell
 * overloads of one name apart.
 */
export const targetFunction = z.object({
  schema: z.string(),
  name: z.string(),
  arguments: z.string(),
});

/** A function in a target database, as {@link targetFunction} parses it. */
export type TargetFunction = z.infer<typeof targetFunction>;

/**
 * What `GET /api/explore/databases/:id/tables` answers: the tables, views, materialized views,
 * partitioned and foreign tables in a database outside Postgres's own schemas, by
 * schema then name, and its functions, but those of extensions, the same way. Partitions aren't
 * listed apart from their parent.
 */
export const targetTableList = z.object({
  tables: z.array(targetTable),
  functions: z.array(targetFunction),
});

/** What {@link targetTableList} parses: a database's tables and functions. */
export type TargetTableList = z.infer<typeof targetTableList>;

/** The most tables one page of a database's tables has. */
export const TABLE_PAGE_SIZE = 200;

/**
 * A page of a database's tables, views and the like, as {@link targetTableList} lists them, by
 * schema then name: `total` is how many there are, or match the search, and `fetched` how many
 * are on this page, at most {@link TABLE_PAGE_SIZE}.
 */
export const targetTablePage = z.object({
  tables: z.array(targetTable),
  total: z.number().int(),
  fetched: z.number().int(),
});

/** What {@link targetTablePage} parses: a page of a database's tables. */
export type TargetTablePage = z.infer<typeof targetTablePage>;

/**
 * The schemas in a database that have tables, outside Postgres's own, by name, each
 * with how many of the tables, views and the like {@link targetTableList} lists are in it.
 */
export const targetSchemaList = z.object({
  schemas: z.array(z.object({ name: z.string(), tables: z.number().int() })),
});

/** What {@link targetSchemaList} parses: a database's schemas. */
export type TargetSchemaList = z.infer<typeof targetSchemaList>;

/**
 * What `GET /api/explore/databases/:id/function` answers: a function's definition, as the
 * `CREATE OR REPLACE FUNCTION` statement `pg_get_functiondef` writes.
 */
export const functionDefinition = z.object({ definition: z.string() });

/**
 * What `GET /api/explore/databases/:id/structure` answers: how a table is made, as Postgres
 * describes it in its catalog. Its columns, with whether they take nulls, their default, which for
 * an identity or generated column says so, and whether they're in its primary key. Its
 * constraints but the not-null ones, which the columns say; its indexes, with their size; its
 * triggers, but those Postgres keeps for itself; and the foreign keys of other tables that refer
 * to it. A view or materialized view has its
 * definition, and a partitioned table its partition key and partitions. `rowEstimate` is
 * Postgres's estimate from its last `ANALYZE`, or null when it hasn't made one, and `size` is a
 * table's or materialized view's with its indexes and TOAST, as `pg_size_pretty` writes it.
 */
export const tableStructure = z.object({
  schema: z.string(),
  name: z.string(),
  kind: tableKind,
  comment: z.string().nullable(),
  rowEstimate: z.number().nullable(),
  size: z.string().nullable(),
  columns: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      notNull: z.boolean(),
      default: z.string().nullable(),
      primaryKey: z.boolean(),
      comment: z.string().nullable(),
    }),
  ),
  constraints: z.array(
    z.object({
      name: z.string(),
      type: z.enum(["primary key", "unique", "foreign key", "check", "exclusion"]),
      definition: z.string(),
    }),
  ),
  indexes: z.array(
    z.object({
      name: z.string(),
      definition: z.string(),
      primary: z.boolean(),
      unique: z.boolean(),
      // An index left invalid by a `CREATE INDEX CONCURRENTLY` that failed, which no query uses.
      valid: z.boolean(),
      size: z.string().nullable(),
    }),
  ),
  triggers: z.array(z.object({ name: z.string(), definition: z.string(), enabled: z.boolean() })),
  referencedBy: z.array(
    z.object({ name: z.string(), schema: z.string(), table: z.string(), definition: z.string() }),
  ),
  definition: z.string().nullable(),
  partitionKey: z.string().nullable(),
  partitions: z.array(z.object({ schema: z.string(), name: z.string(), bound: z.string() })),
});

/** A table's structure, as {@link tableStructure} parses it. */
export type TableStructure = z.infer<typeof tableStructure>;

/** A column of a table's rows: its name and its type as Postgres writes it, like `varchar(80)`. */
export const resultColumn = z.object({ name: z.string(), type: z.string() });

/** A column, as {@link resultColumn} parses it. */
export type ResultColumn = z.infer<typeof resultColumn>;

/** A table, view or the like in a target database, with its columns in their order. */
export const catalogTable = targetTable.extend({ columns: z.array(resultColumn) });

/** A table and its columns, as {@link catalogTable} parses it. */
export type CatalogTable = z.infer<typeof catalogTable>;

/**
 * What `GET /api/explore/databases/:id/catalog` answers: the tables and functions
 * `GET /api/explore/databases/:id/tables` lists, each table with its columns, as the API last
 * read them. The API keeps them in memory and reads them again as often as the settings say,
 * every 15 minutes unless an admin changes it, so the SQL editor can complete their names without
 * asking the database each time. Both are empty for a database added or changed since the last
 * read.
 */
export const targetCatalog = z.object({
  tables: z.array(catalogTable),
  functions: z.array(targetFunction),
});

/** What {@link targetCatalog} parses: a database's tables, their columns and its functions. */
export type TargetCatalog = z.infer<typeof targetCatalog>;

/**
 * What `GET /api/explore/fdw` answers: whether multi-database queries work on pg_select1's server,
 * and if so, the databases they read, each with the tables they get, by their own schema names,
 * and those the caller can explore that they leave out, each with why. With `available` false,
 * `reason` says what's missing.
 */
export const fdwOverview = z.discriminatedUnion("available", [
  z.object({
    available: z.literal(true),
    databases: z.array(explorableDatabase.extend({ tables: z.array(catalogTable) })),
    leftOut: z.array(explorableDatabase.extend({ reason: z.string() })),
  }),
  z.object({ available: z.literal(false), reason: z.string() }),
]);

/** What {@link fdwOverview} parses. */
export type FdwOverview = z.infer<typeof fdwOverview>;

/**
 * What `GET /api/explore/databases/:id/rows` answers: a table's columns and its rows, each
 * value as Postgres prints it, or `null`. At most `rowCap` rows come back; `truncated` says
 * there are more.
 */
export const tableRows = z.object({
  columns: z.array(resultColumn),
  rows: z.array(z.array(z.string().nullable())),
  truncated: z.boolean(),
  rowCap: z.number().int(),
});

/** A table's rows, as {@link tableRows} parses it. */
export type TableRows = z.infer<typeof tableRows>;

/** The longest SQL a query may be, in characters. */
export const MAX_SQL_LENGTH = 100_000;

// One SQL statement, as a query to run or save has it.
const querySql = z
  .string({ message: "Write a query" })
  .trim()
  .min(1, "Write a query")
  .max(MAX_SQL_LENGTH, `A query is at most ${MAX_SQL_LENGTH.toLocaleString("en")} characters`);

/**
 * The most rows of a query the explorer reads, page by page. Each page runs the statement again
 * and skips the rows before it, so pages far down would read ever more of the database's rows.
 */
export const MAX_QUERY_ROWS = 10_000;

/**
 * What `POST /api/explore/databases/:id/query` takes: one SQL statement to run, and how many
 * of its rows to skip, for a page past the first. `POST /api/explore/fdw-query` takes the same,
 * for a statement on every database at once, written as `<database>__<schema>.<table>`.
 */
export const runQueryRequest = z.object({
  sql: querySql,
  offset: z
    .number()
    .int()
    .min(0)
    .max(
      MAX_QUERY_ROWS,
      `The explorer reads at most ${MAX_QUERY_ROWS.toLocaleString("en")} rows of a query`,
    )
    .optional(),
});

/** A query to run, as {@link runQueryRequest} takes it. */
export type RunQueryRequest = z.input<typeof runQueryRequest>;

/**
 * What `POST /api/explore/databases/:id/query` answers: the columns the statement returns, with
 * their types, and its rows as {@link tableRows} has them, with how long it took on the database.
 */
export const queryResult = tableRows.extend({ durationMs: z.number() });

/** A query's result, as {@link queryResult} parses it. */
export type QueryResult = z.infer<typeof queryResult>;

/**
 * Who sees a saved query or a dashboard: only the user who saved it (`private`), or everyone signed in
 * (`public`). Only editors and admins share queries with everyone.
 */
export const queryScope = z.enum(["private", "public"]);

/** One of the {@link queryScope}s. */
export type QueryScope = z.infer<typeof queryScope>;

/** What a folder holds: saved queries (`query`), dashboards (`dashboard`), or alerts (`alert`). */
export const folderKind = z.enum(["query", "dashboard", "alert"]);

/** One of the {@link folderKind}s. */
export type FolderKind = z.infer<typeof folderKind>;

/**
 * A folder of saved queries, of dashboards or of alerts, as `GET /api/folders` answers it: what
 * it holds, who sees it, as for what's in it, and the folder it's in, `null` at the top. Its
 * scope is set as it's made and never changes: a private folder holds its owner's private
 * queries, dashboards or alerts, a public one public ones. `owner` is who made it, `null` once they've been
 * deleted, and `canEdit` whether the caller can rename, move or delete it and put things in it.
 */
export const folder = z.object({
  id: z.string(),
  name: z.string(),
  kind: folderKind,
  scope: queryScope,
  parentId: z.string().nullable(),
  owner: z.object({ id: z.string(), name: z.string() }).nullable(),
  canEdit: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** A folder, as {@link folder} parses it. */
export type Folder = z.infer<typeof folder>;

/** What `GET /api/folders` answers: the folders the caller sees, of every kind, by name. */
export const folderList = z.object({ folders: z.array(folder) });

const folderName = z.string().trim().min(1, "Give the folder a name").max(200);

// The folder something is in, or `null` for the top.
const folderId = z.uuid({ message: "There's no such folder" }).nullable();

/**
 * The body of `POST /api/folders`: a folder to make for saved queries, dashboards or alerts, in
 * `parentId`, a folder of the same kind and scope, or at the top. `scope` has no default, since
 * it can't be changed afterwards.
 */
export const createFolderRequest = z.object({
  name: folderName,
  kind: folderKind,
  scope: queryScope,
  parentId: folderId.default(null),
});

/** A folder to make, as {@link createFolderRequest} takes it. */
export type CreateFolderRequest = z.input<typeof createFolderRequest>;

/**
 * The body of `PATCH /api/folders/:id`: a new name, or another folder to move it into, of the
 * same kind and scope and not inside it, `null` for the top. What it holds and who sees it don't
 * change.
 */
export const updateFolderRequest = z.object({
  name: folderName.optional(),
  parentId: folderId.optional(),
});

/** A change to a folder, as {@link updateFolderRequest} takes it. */
export type UpdateFolderRequest = z.input<typeof updateFolderRequest>;

/** The kinds of chart a result can be drawn as: bars, a line, the area under a line, or a pie. */
export const chartKind = z.enum(["bar", "line", "area", "pie"]);

/** One of the {@link chartKind}s. */
export type ChartKind = z.infer<typeof chartKind>;

/**
 * How a saved query's result is shown, in the explorer as it opens and on dashboards: as a
 * table of its rows, as a chart of the kind it says, or as the one number in its first row's
 * first column. A chart's columns aren't kept: they're read from the order of the result's.
 */
export const queryDisplay = z.discriminatedUnion("type", [
  z.object({ type: z.literal("table") }),
  z.object({ type: z.literal("chart"), kind: chartKind }),
  z.object({ type: z.literal("number") }),
]);

/** How a saved query's result is shown, as {@link queryDisplay} parses it. */
export type QueryDisplay = z.infer<typeof queryDisplay>;

/** One of the ways a {@link queryDisplay} shows a result. */
export type QueryDisplayType = QueryDisplay["type"];

/**
 * A saved query as `GET /api/saved-queries` answers it: its SQL, where it runs, who sees it and
 * how its result is shown. It runs on `database`, or on every database at once, through
 * postgres_fdw, when `fdw` is set, with `database` `null`. `database` is `null` too when it
 * was deleted or isn't one the caller can explore. `folderId` is the folder of queries it's in,
 * `null` at the top. `owner` is who saved it, `null` once they've been deleted, and `canEdit`
 * whether the caller can change or delete it.
 */
export const savedQuery = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  sql: z.string(),
  scope: queryScope,
  fdw: z.boolean(),
  database: explorableDatabase.nullable(),
  display: queryDisplay,
  folderId: z.string().nullable(),
  owner: z.object({ id: z.string(), name: z.string() }).nullable(),
  canEdit: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** A saved query, as {@link savedQuery} parses it. */
export type SavedQuery = z.infer<typeof savedQuery>;

/** What `GET /api/saved-queries` answers: the saved queries the caller sees, by name. */
export const savedQueryList = z.object({ savedQueries: z.array(savedQuery) });

const savedQueryName = z.string().trim().min(1, "Give the query a name").max(200);

// A blank description is none, so a form's empty field can be sent as it is.
const savedQueryDescription = z
  .string()
  .trim()
  .max(2000, "Use at most 2,000 characters")
  .nullable()
  .optional()
  .transform((value) => (value === "" ? null : value));

// The database a saved query runs on, which a multi-database one has none of.
const savedQueryDatabaseId = z.uuid({ message: "There's no such database" }).nullable();

/**
 * Checks that a saved query, or a change to one, on every database at once with `fdw` doesn't
 * pick a database too. A schema of its fields, as the MCP server's, adds it as the requests do.
 */
export function checkFdwHasNoDatabase<
  T extends z.ZodType<{ fdw?: boolean; databaseId?: string | null }>,
>(schema: T): T {
  return schema.refine((query) => !query.fdw || !query.databaseId, {
    path: ["databaseId"],
    message: "A multi-database query runs on every database, so pick none",
  });
}

/**
 * Checks that a query to save runs somewhere, and in one place only: on every database at once
 * with `fdw`, or on its `databaseId`.
 */
export function checkSavedQueryPlace<
  T extends z.ZodType<{ fdw: boolean; databaseId?: string | null }>,
>(schema: T): T {
  return checkFdwHasNoDatabase(schema).refine((query) => query.fdw || query.databaseId, {
    path: ["databaseId"],
    message: "Pick a database",
  });
}

/**
 * The fields of {@link createSavedQueryRequest}, without its checks of where the query runs, for
 * a schema that leaves one out, as the MCP server's leaves out `scope`.
 */
export const savedQueryFields = z.object({
  name: savedQueryName,
  description: savedQueryDescription,
  sql: querySql,
  scope: queryScope.default("private"),
  fdw: z.boolean().default(false),
  databaseId: savedQueryDatabaseId.optional(),
  display: queryDisplay.default({ type: "table" }),
});

/**
 * The body of `POST /api/saved-queries`: a query to save, on `databaseId`, or on every
 * database at once when `fdw` is set, with no `databaseId`. It's private unless `scope`
 * says public, shown as a table unless `display` says otherwise, and at the top unless
 * `folderId` is a folder of queries of its scope.
 */
export const createSavedQueryRequest = checkSavedQueryPlace(
  savedQueryFields.extend({ folderId: folderId.default(null) }),
);

/** A query to save, as {@link createSavedQueryRequest} takes it. */
export type CreateSavedQueryRequest = z.input<typeof createSavedQueryRequest>;

/**
 * The fields of {@link updateSavedQueryRequest}, without its check of where the query runs, for
 * a schema that leaves one out, as the MCP server's leaves out `scope`.
 */
export const savedQueryChanges = z.object({
  name: savedQueryName.optional(),
  description: savedQueryDescription,
  sql: querySql.optional(),
  scope: queryScope.optional(),
  fdw: z.boolean().optional(),
  databaseId: savedQueryDatabaseId.optional(),
  display: queryDisplay.optional(),
});

/**
 * The body of `PATCH /api/saved-queries/:id`: the fields to change. A blank or `null`
 * `description` removes it. Where it runs, `fdw` or `databaseId`, is kept as it was saved: a
 * query to run elsewhere is saved as a new one. Only one whose database was deleted is given
 * another, or set to run on every database. `folderId` moves it into a folder of queries of its scope,
 * or to the top with `null`; changing its `scope` takes it out of its folder, unless `folderId`
 * gives one of its new scope.
 */
export const updateSavedQueryRequest = checkFdwHasNoDatabase(
  savedQueryChanges.extend({ folderId: folderId.optional() }),
);

/** A change to a saved query, as {@link updateSavedQueryRequest} takes it. */
export type UpdateSavedQueryRequest = z.input<typeof updateSavedQueryRequest>;

/** The fields of a saved query its history keeps: its SQL, name, description and who sees it. */
export const savedQueryField = z.enum(["sql", "name", "description", "scope"]);

/** One of the {@link savedQueryField}s. */
export type SavedQueryField = z.infer<typeof savedQueryField>;

/**
 * One change in a saved query's history: the value one of its fields took, as it was saved or
 * changed, `null` for a description removed, by `user`, `null` once they've been deleted. A
 * value saved again from an older revision is a new revision on top.
 */
export const savedQueryRevision = z.object({
  id: z.string(),
  field: savedQueryField,
  value: z.string().nullable(),
  user: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
});

/** A change to a saved query, as {@link savedQueryRevision} parses it. */
export type SavedQueryRevision = z.infer<typeof savedQueryRevision>;

/**
 * What `GET /api/saved-queries/:id/revisions` answers: every change to the query, newest first.
 */
export const savedQueryRevisionList = z.object({ revisions: z.array(savedQueryRevision) });

/**
 * What's on a dashboard, one under another: a saved query, shown as the query's `display` says,
 * or a title over the queries after it. A query's `savedQuery` is `null` when the caller doesn't
 * see it, as with someone else's private query on a public dashboard; `savedQueryId` is there
 * all the same, so the dashboard can be changed without losing it.
 */
export const dashboardItem = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("query"),
    id: z.string(),
    savedQueryId: z.string(),
    savedQuery: savedQuery.nullable(),
  }),
  z.object({ kind: z.literal("title"), id: z.string(), title: z.string() }),
]);

/** A saved query or a title on a dashboard, as {@link dashboardItem} parses it. */
export type DashboardItem = z.infer<typeof dashboardItem>;

/** How often a dashboard can run its queries again by itself, in minutes. */
export const DASHBOARD_REFRESH_MINUTES = [3, 5, 10, 15, 30, 60] as const;

/** One of the {@link DASHBOARD_REFRESH_MINUTES}. */
export type DashboardRefreshMinutes = (typeof DASHBOARD_REFRESH_MINUTES)[number];

/**
 * A dashboard as `GET /api/dashboards` answers it: its title, description and who sees it, as
 * for a saved query, how many queries are on it, titles aside, and how often it runs them again
 * by itself while it's open, in minutes, `null` for only when asked. `folderId` is the folder of
 * dashboards it's in, `null` at the top. `owner` is who made it, `null` once they've been
 * deleted, and `canEdit` whether the caller can change or delete it.
 */
export const dashboardSummary = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  scope: queryScope,
  itemCount: z.number().int(),
  refreshMinutes: z.number().int().nullable(),
  folderId: z.string().nullable(),
  owner: z.object({ id: z.string(), name: z.string() }).nullable(),
  canEdit: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** A dashboard in a list, as {@link dashboardSummary} parses it. */
export type DashboardSummary = z.infer<typeof dashboardSummary>;

/** What `GET /api/dashboards` answers: the dashboards the caller sees, by name. */
export const dashboardList = z.object({ dashboards: z.array(dashboardSummary) });

/** A dashboard as `GET /api/dashboards/:id` answers it: its summary and its queries, in order. */
export const dashboard = dashboardSummary.extend({ items: z.array(dashboardItem) });

/** A dashboard, as {@link dashboard} parses it. */
export type Dashboard = z.infer<typeof dashboard>;

/** The most queries and titles a dashboard can have, together. */
export const MAX_DASHBOARD_ITEMS = 50;

const dashboardName = z.string().trim().min(1, "Give the dashboard a title").max(200);

/** A saved query to put on a dashboard, by its id, or a title: one or the other. */
export const dashboardItemInput = z
  .object({
    savedQueryId: z.uuid({ message: "There's no such saved query" }).optional(),
    title: z.string().trim().min(1, "Give the title some text").max(200).optional(),
  })
  .refine((item) => (item.savedQueryId === undefined) !== (item.title === undefined), {
    message: "Put a saved query or a title on a dashboard",
  });

/** A saved query or a title to put on a dashboard, as {@link dashboardItemInput} takes it. */
export type DashboardItemInput = z.input<typeof dashboardItemInput>;

// What's on a dashboard, first one first, each replacing what was there.
const dashboardItems = z
  .array(dashboardItemInput)
  .max(MAX_DASHBOARD_ITEMS, `A dashboard has at most ${MAX_DASHBOARD_ITEMS} queries and titles`);

// How often a dashboard runs its queries again by itself, or `null` for only when asked.
const dashboardRefresh = z
  .literal(DASHBOARD_REFRESH_MINUTES, {
    message: "Run them again every 3, 5, 10, 15 or 30 minutes, or every hour",
  })
  .nullable();

/**
 * The body of `POST /api/dashboards`: a dashboard to make, private unless `scope` says public,
 * with the saved queries and titles on it, if any yet, first one first, each query once. It runs
 * its queries again only when asked unless `refreshMinutes` says how often, and it's at the top
 * unless `folderId` is a folder of dashboards of its scope.
 */
export const createDashboardRequest = z.object({
  name: dashboardName,
  description: savedQueryDescription,
  scope: queryScope.default("private"),
  refreshMinutes: dashboardRefresh.default(null),
  items: dashboardItems.default([]),
  folderId: folderId.default(null),
});

/** A dashboard to make, as {@link createDashboardRequest} takes it. */
export type CreateDashboardRequest = z.input<typeof createDashboardRequest>;

/**
 * The body of `PATCH /api/dashboards/:id`: the fields to change. `items`, when given, replaces
 * every query and title on it, in the order given, so it's how they're added, removed and moved;
 * a query that's on it already can't be added again. A blank or `null` `description` removes it,
 * and a `null` `refreshMinutes` has it run its queries again only when asked. `folderId` moves it
 * as it moves a saved query, and changing its `scope` takes it out of its folder the same way.
 */
export const updateDashboardRequest = z.object({
  name: dashboardName.optional(),
  description: savedQueryDescription,
  scope: queryScope.optional(),
  refreshMinutes: dashboardRefresh.optional(),
  items: dashboardItems.optional(),
  folderId: folderId.optional(),
});

/** A change to a dashboard, as {@link updateDashboardRequest} takes it. */
export type UpdateDashboardRequest = z.input<typeof updateDashboardRequest>;

/** How often an alert runs its query, in minutes: every 5, 15 or 30 minutes, or 1, 4 or 24 hours. */
export const ALERT_INTERVAL_MINUTES = [5, 15, 30, 60, 240, 1440] as const;

/** One of the {@link ALERT_INTERVAL_MINUTES}. */
export type AlertIntervalMinutes = (typeof ALERT_INTERVAL_MINUTES)[number];

/** When an alert triggers: when its query answers rows (`rows`), or none (`empty`). */
export const alertCondition = z.enum(["rows", "empty"]);

/** One of the {@link alertCondition}s. */
export type AlertCondition = z.infer<typeof alertCondition>;

/** How an alert's last run went: fine (`ok`), `triggered`, or its query failed (`error`). */
export const alertState = z.enum(["ok", "triggered", "error"]);

/** One of the {@link alertState}s. */
export type AlertState = z.infer<typeof alertState>;

/** What an alert's event says happened: it `triggered`, it `resolved`, or its query failed. */
export const alertEventKind = z.enum(["triggered", "resolved", "error"]);

/** One of the {@link alertEventKind}s. */
export type AlertEventKind = z.infer<typeof alertEventKind>;

/**
 * An alert as `GET /api/alerts` answers it: the saved query it runs every `intervalMinutes`,
 * triggering when it answers rows or none, as `triggerWhen` says, and who sees it, as for a saved
 * query. `savedQuery` is `null` when the caller doesn't see the query, as when a public alert's
 * query was made private since. `state` is how its last run, at `lastRunAt`, went, with
 * `lastError` when its query failed; both are `null` until it first runs, and `state` again when
 * its query or condition changes. `folderId` is the folder of alerts it's in, `null` at the top.
 * `owner` is who made it, `null` once they've been deleted, and
 * `canEdit` whether the caller can change or delete it.
 */
export const alert = z.object({
  id: z.string(),
  name: z.string(),
  scope: queryScope,
  savedQueryId: z.string(),
  savedQuery: z.object({ id: z.string(), name: z.string() }).nullable(),
  intervalMinutes: z.number().int(),
  triggerWhen: alertCondition,
  state: alertState.nullable(),
  lastRunAt: z.iso.datetime().nullable(),
  lastError: z.string().nullable(),
  folderId: z.string().nullable(),
  owner: z.object({ id: z.string(), name: z.string() }).nullable(),
  canEdit: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** An alert, as {@link alert} parses it. */
export type Alert = z.infer<typeof alert>;

/** What `GET /api/alerts` answers: the alerts the caller sees, by name. */
export const alertList = z.object({ alerts: z.array(alert) });

const alertName = z.string().trim().min(1, "Give the alert a name").max(200);

const alertInterval = z.literal(ALERT_INTERVAL_MINUTES, {
  message: "Run it every 5, 15 or 30 minutes, or every 1, 4 or 24 hours",
});

const alertSavedQueryId = z.uuid({ message: "There's no such saved query" });

/**
 * The body of `POST /api/alerts`: an alert to make on a saved query the caller sees, private
 * unless `scope` says public, which only editors and admins can, and only on a public query. It's
 * at the top unless `folderId` is a folder of alerts of its scope.
 */
export const createAlertRequest = z.object({
  name: alertName,
  scope: queryScope.default("private"),
  savedQueryId: alertSavedQueryId,
  intervalMinutes: alertInterval,
  triggerWhen: alertCondition,
  folderId: folderId.default(null),
});

/** An alert to make, as {@link createAlertRequest} takes it. */
export type CreateAlertRequest = z.input<typeof createAlertRequest>;

/**
 * The body of `PATCH /api/alerts/:id`: the fields to change. Changing its query or condition
 * starts it again, as one not yet run, so it triggers on its next run if it should. `folderId`
 * moves it as it moves a saved query, and changing its `scope` takes it out of its folder the
 * same way.
 */
export const updateAlertRequest = z.object({
  name: alertName.optional(),
  scope: queryScope.optional(),
  savedQueryId: alertSavedQueryId.optional(),
  intervalMinutes: alertInterval.optional(),
  triggerWhen: alertCondition.optional(),
  folderId: folderId.optional(),
});

/** A change to an alert, as {@link updateAlertRequest} takes it. */
export type UpdateAlertRequest = z.input<typeof updateAlertRequest>;

/**
 * One change of an alert's state, as `GET /api/alert-events` answers it: it triggered, resolved
 * or its query started failing, with how many rows its query answered, up to the row cap
 * (`truncated` past it), or the error. `alert` says who sees its alert, as `scope`.
 * `savedQuery` is the query its alert runs, `null` when the caller doesn't see it, as for
 * {@link alert}.
 */
export const alertEvent = z.object({
  id: z.string(),
  alert: z.object({ id: z.string(), name: z.string(), scope: queryScope }),
  savedQuery: z.object({ id: z.string(), name: z.string() }).nullable(),
  kind: alertEventKind,
  rowCount: z.number().int().nullable(),
  truncated: z.boolean(),
  error: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

/** An alert's event, as {@link alertEvent} parses it. */
export type AlertEvent = z.infer<typeof alertEvent>;

/**
 * The most events `GET /api/alert-events` answers at once, newest first: how many it answers
 * unless asked for fewer with `limit`.
 */
export const ALERT_EVENT_LIMIT = 200;

/**
 * What `GET /api/alert-events` answers: the latest events of the alerts the caller sees, and
 * `next`, to pass as `before` for the ones before them, `null` when there are none.
 */
export const alertEventList = z.object({
  events: z.array(alertEvent),
  next: z.string().nullable(),
});

/** A page of alert events, as {@link alertEventList} parses it. */
export type AlertEventList = z.infer<typeof alertEventList>;

/**
 * The most unread events `GET /api/alert-events/unread` counts: past it, the bell shows one less
 * and a plus, as "99+".
 */
export const UNREAD_ACTIVITY_LIMIT = 100;

/**
 * Where the caller is with the activity page, as `GET /api/alert-events/unread` and
 * `POST /api/alert-events/seen` answer it: when the newest event they've seen there was made,
 * `seenAt`, and how many events of the alerts they see were made since, up to
 * {@link UNREAD_ACTIVITY_LIMIT}.
 */
export const unreadActivity = z.object({
  count: z.number().int(),
  seenAt: z.iso.datetime(),
});

/** Unread activity, as {@link unreadActivity} parses it. */
export type UnreadActivity = z.infer<typeof unreadActivity>;

/**
 * What `POST /api/alert-events/seen` takes: when the newest event the activity page showed was
 * made, to count those up to it as seen.
 */
export const markActivitySeenRequest = z.object({ at: z.iso.datetime() });

/**
 * How often the API can read every database's catalog again, for the SQL editor to complete,
 * in minutes: each a multiple of the 15 minutes the job checks on, and dividing a day.
 */
export const CATALOG_REFRESH_MINUTES = [15, 60, 240, 1440] as const;

/** One of the {@link CATALOG_REFRESH_MINUTES}. */
export type CatalogRefreshMinutes = (typeof CATALOG_REFRESH_MINUTES)[number];

/** How often the catalog is read until an admin says otherwise. */
export const DEFAULT_CATALOG_REFRESH_MINUTES: CatalogRefreshMinutes = 15;

/**
 * pg_select1's settings, as `GET /api/settings` answers them, for admins: how often, in
 * minutes, the API reads every database's tables, columns and functions again for the SQL
 * editor to complete.
 */
export const settings = z.object({ catalogRefreshMinutes: z.number().int() });

/** pg_select1's settings, as {@link settings} parses them. */
export type Settings = z.infer<typeof settings>;

/** The body of `PATCH /api/settings`: the settings to change. */
export const updateSettingsRequest = z.object({
  catalogRefreshMinutes: z
    .literal(CATALOG_REFRESH_MINUTES, {
      message: "Read the catalog every 15 minutes, every hour, every 4 hours or every day",
    })
    .optional(),
});

/** A change to pg_select1's settings, as {@link updateSettingsRequest} takes it. */
export type UpdateSettingsRequest = z.input<typeof updateSettingsRequest>;
