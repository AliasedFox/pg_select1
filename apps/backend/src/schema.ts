import { defineRelations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  snakeCase,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// The schema of pg_select1's own database, every table in the `public` schema. Target databases
// are never described here.
//
// After changing it, run `bun run db:generate <change>` to write its migration into
// `migrations/`, which `pg_select1 serve` applies as it starts (`src/migrate.ts`).
//
// Columns are named after their fields in snake_case (`snakeCase.table`). Enums are text columns
// with a check constraint, not Postgres enums, so a value is added without `ALTER TYPE`.

/**
 * What a user may do: an admin manages users and databases, an editor also shares saved
 * queries with everyone, and a viewer saves queries only for themselves.
 */
const roles = ["admin", "editor", "viewer"] as const;

/** Light or dark for a user's pages: the system's (the default), or light or dark whatever it says. */
const themes = ["system", "light", "dark"] as const;

/** How a database uses TLS, named after libpq's `sslmode`s it behaves like. */
const sslModes = ["disable", "require", "verify-full"] as const;

/** Who sees a saved query or a dashboard: only the user who saved it, or everyone signed in. */
const queryScopes = ["private", "public"] as const;

/**
 * How a saved query's result is shown, in the explorer and on dashboards: as a table of its
 * rows, as a chart, or as the one number in its first row's first column.
 */
const queryDisplays = ["table", "chart", "number"] as const;

/** How a chart of a saved query's result draws it: as bars, a line, an area or a pie. */
const chartKinds = ["bar", "line", "area", "pie"] as const;

/** The fields of a saved query its history keeps: its SQL, name, description and who sees it. */
const savedQueryFields = ["sql", "name", "description", "scope"] as const;

/** What a folder holds: saved queries, dashboards, or alerts. */
const folderKinds = ["query", "dashboard", "alert"] as const;

/** What happened to a database's foreign tables in `pg_select1_fdw`: built, or dropped. */
const fdwActions = ["build", "drop"] as const;

/** How often an alert runs its query, in minutes: every 5, 15 or 30 minutes, or 1, 4 or 24 hours. */
const alertIntervals = [5, 15, 30, 60, 240, 1440] as const;

/** When an alert triggers: when its query answers rows, or when it answers none. */
const alertConditions = ["rows", "empty"] as const;

/** How an alert's last run went: fine, triggered, or its query failed. */
const alertStates = ["ok", "triggered", "error"] as const;

/** What an alert's event says happened: it triggered, it resolved, or its query failed. */
const alertEventKinds = ["triggered", "resolved", "error"] as const;

// Ids and timestamps are made here rather than by the database, as Better Auth makes its own.
const id = () =>
  uuid()
    .primaryKey()
    .$defaultFn(() => Bun.randomUUIDv7());
const at = () => timestamp({ precision: 3, withTimezone: true });
const createdAt = () =>
  at()
    .notNull()
    .$defaultFn(() => new Date());
const updatedAt = () => createdAt().$onUpdate(() => new Date());

// The check that keeps a text column to an enum's values, named as Postgres names a check.
function oneOf(table: string, column: string, values: readonly string[]) {
  const list = sql.raw(values.map((value) => `'${value}'`).join(", "));
  return check(`${table}_${column}_check`, sql`${sql.identifier(column)} IN (${list})`);
}

// A foreign key named as Postgres names one, `<table>_<column>_fkey`, rather than as drizzle-kit
// does, which adds the referenced table and column.
function references(
  name: string,
  column: AnyPgColumn,
  target: AnyPgColumn,
  onDelete: "cascade" | "set null",
) {
  return foreignKey({ name, columns: [column], foreignColumns: [target] }).onDelete(onDelete);
}

// `users`, `sessions`, `accounts` and `verifications` are Better Auth's tables: it reads and
// writes them through `pg` (`src/auth.ts` maps its field names to these columns), and this schema
// owns their DDL like every other table's.

/** Someone who signs in to pg_select1. */
export const users = snakeCase.table(
  "users",
  {
    id: id(),
    name: text().notNull(),
    email: text().notNull().unique("users_email_key"),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    role: text({ enum: roles }).notNull().default("viewer"),
    theme: text({ enum: themes }).notNull().default("system"),
    // When the newest alert event they've seen on the activity page was made; those since are
    // unread. Unset for someone who's never opened it, for whom those since they joined are.
    activitySeenAt: at(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  () => [oneOf("users", "role", roles), oneOf("users", "theme", themes)],
);

/** A signed-in browser, by the token in its cookie. */
export const sessions = snakeCase.table(
  "sessions",
  {
    id: id(),
    token: text().notNull().unique("sessions_token_key"),
    userId: uuid().notNull(),
    expiresAt: at().notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    references("sessions_user_id_fkey", t.userId, users.id, "cascade"),
  ],
);

/** One per way a user signs in: `credential` holds the password hash, an OIDC provider its tokens. */
export const accounts = snakeCase.table(
  "accounts",
  {
    id: id(),
    userId: uuid().notNull(),
    providerId: text().notNull(),
    accountId: text().notNull(),
    password: text(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: at(),
    refreshTokenExpiresAt: at(),
    scope: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    references("accounts_user_id_fkey", t.userId, users.id, "cascade"),
  ],
);

/** Short-lived tokens, such as the one in an invite or password reset link. */
export const verifications = snakeCase.table(
  "verifications",
  {
    id: id(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: at().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/**
 * A target database people explore and alert on. Only admins see the credentials' fields, and
 * the password never leaves the API: it's AES-GCM ciphertext (`src/crypto.ts`). Non-admins can
 * use a database only once an admin makes it visible.
 *
 * `fdwHostOverride` and `fdwPortOverride` are usually empty: they override `host` and `port` for
 * fdw queries only, when pg_select1's database server, which makes their connections, reaches
 * the target at another address than the API does (`docs/queries.md`).
 */
export const databases = snakeCase.table(
  "databases",
  {
    id: id(),
    name: text().notNull().unique("databases_name_key"),
    host: text().notNull(),
    port: integer().notNull(),
    fdwHostOverride: text(),
    fdwPortOverride: integer(),
    dbname: text().notNull(),
    username: text().notNull(),
    encryptedPassword: text(),
    sslMode: text({ enum: sslModes }).notNull().default("require"),
    visible: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  () => [oneOf("databases", "ssl_mode", sslModes)],
);

/**
 * A folder of saved queries, of dashboards or of alerts, as `kind` says, in another folder of the same kind
 * and scope (`parentId`), or at the top. Who sees it and who can change it go as for what it
 * holds, and its scope is set as it's made, never changed: a private folder holds only its
 * owner's private queries, dashboards or alerts, and a public one only public ones. Only an empty one
 * is deleted, so deleting a folder never takes what's in it; were one deleted all the same, what
 * was in it would go to the top.
 */
export const folders = snakeCase.table(
  "folders",
  {
    id: id(),
    name: text().notNull(),
    kind: text({ enum: folderKinds }).notNull(),
    scope: text({ enum: queryScopes }).notNull(),
    parentId: uuid(),
    ownerId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("folders_owner_id_idx").on(t.ownerId),
    index("folders_parent_id_idx").on(t.parentId),
    references("folders_parent_id_fkey", t.parentId, t.id, "set null"),
    references("folders_owner_id_fkey", t.ownerId, users.id, "set null"),
    oneOf("folders", "kind", folderKinds),
    oneOf("folders", "scope", queryScopes),
  ],
);

/**
 * A query someone saved to run again. A private one goes with its owner; a public one stays
 * when its owner is deleted, with no owner (`src/modules/user/service.ts` deletes the private
 * ones first). It runs on its database, or on every database at once when `fdw` is set,
 * which takes none (`docs/queries.md`); deleting its database leaves it with none, to run on
 * another. Its result is shown as `display` says, and `chartKind` is set only for a chart. It's
 * in a folder of queries of its scope, or at the top without one.
 */
export const savedQueries = snakeCase.table(
  "saved_queries",
  {
    id: id(),
    name: text().notNull(),
    description: text(),
    sql: text().notNull(),
    scope: text({ enum: queryScopes }).notNull().default("private"),
    fdw: boolean().notNull().default(false),
    databaseId: uuid(),
    display: text({ enum: queryDisplays }).notNull().default("table"),
    chartKind: text({ enum: chartKinds }),
    folderId: uuid(),
    ownerId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("saved_queries_owner_id_idx").on(t.ownerId),
    index("saved_queries_database_id_idx").on(t.databaseId),
    index("saved_queries_folder_id_idx").on(t.folderId),
    references("saved_queries_owner_id_fkey", t.ownerId, users.id, "set null"),
    references("saved_queries_folder_id_fkey", t.folderId, folders.id, "set null"),
    references("saved_queries_database_id_fkey", t.databaseId, databases.id, "set null"),
    oneOf("saved_queries", "scope", queryScopes),
    oneOf("saved_queries", "display", queryDisplays),
    oneOf("saved_queries", "chart_kind", chartKinds),
    check("saved_queries_fdw_no_database", sql`NOT fdw OR database_id IS NULL`),
  ],
);

/**
 * One change to a saved query: the value one of its fields took, as the query was saved or
 * changed, by `userId`, `null` once they've been deleted. A description removed is a `null`
 * `value`. Restoring an older value adds a revision, so history only grows; it goes with the
 * query.
 */
export const savedQueryRevisions = snakeCase.table(
  "saved_query_revisions",
  {
    id: id(),
    savedQueryId: uuid().notNull(),
    field: text({ enum: savedQueryFields }).notNull(),
    value: text(),
    userId: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    index("saved_query_revisions_saved_query_id_created_at_idx").on(t.savedQueryId, t.createdAt),
    index("saved_query_revisions_user_id_idx").on(t.userId),
    references(
      "saved_query_revisions_saved_query_id_fkey",
      t.savedQueryId,
      savedQueries.id,
      "cascade",
    ),
    references("saved_query_revisions_user_id_fkey", t.userId, users.id, "set null"),
    oneOf("saved_query_revisions", "field", savedQueryFields),
  ],
);

/**
 * Saved queries shown together, one under another. Who sees it and who can change it go as for
 * a saved query, and so does what happens to it when its owner is deleted. Its queries run again
 * every `refreshMinutes` while it's open, or only when asked to without it. Like a saved query,
 * it's in a folder of dashboards of its scope, or at the top.
 */
export const dashboards = snakeCase.table(
  "dashboards",
  {
    id: id(),
    name: text().notNull(),
    description: text(),
    scope: text({ enum: queryScopes }).notNull().default("private"),
    refreshMinutes: integer(),
    folderId: uuid(),
    ownerId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("dashboards_owner_id_idx").on(t.ownerId),
    index("dashboards_folder_id_idx").on(t.folderId),
    references("dashboards_owner_id_fkey", t.ownerId, users.id, "set null"),
    references("dashboards_folder_id_fkey", t.folderId, folders.id, "set null"),
    oneOf("dashboards", "scope", queryScopes),
  ],
);

/**
 * A saved query on a dashboard, shown as the query's `display` says, or a title over the queries
 * after it: one of `savedQueryId` and `title`. First one first. A query is put on a dashboard
 * only once, though dashboards from before that rule may have one twice. Deleting the query
 * takes it off its dashboards.
 */
export const dashboardItems = snakeCase.table(
  "dashboard_items",
  {
    id: id(),
    dashboardId: uuid().notNull(),
    savedQueryId: uuid(),
    title: text(),
    position: integer().notNull(),
  },
  (t) => [
    index("dashboard_items_dashboard_id_idx").on(t.dashboardId),
    index("dashboard_items_saved_query_id_idx").on(t.savedQueryId),
    references("dashboard_items_dashboard_id_fkey", t.dashboardId, dashboards.id, "cascade"),
    references("dashboard_items_saved_query_id_fkey", t.savedQueryId, savedQueries.id, "cascade"),
  ],
);

/**
 * pg_select1's settings, which admins change: one row, with `id` 1, made the first time one is
 * changed, so until then the API goes by the columns' defaults.
 */
export const settings = snakeCase.table(
  "settings",
  {
    id: integer().primaryKey(),
    catalogRefreshMinutes: integer().notNull().default(15),
    updatedAt: updatedAt(),
  },
  () => [check("settings_one_row", sql`id = 1`)],
);

/**
 * Each time a database's foreign tables in `pg_select1_fdw` were built or dropped, kept 90
 * days (`docs/queries.md`). Its latest row for a database says whether they're current: a
 * build from the catalog `hash` and the database's settings as of `settingsAt`. It keeps the
 * database's name, so a row outlives its database.
 */
export const fdwBuilds = snakeCase.table(
  "fdw_builds",
  {
    id: id(),
    action: text({ enum: fdwActions }).notNull(),
    databaseId: uuid(),
    databaseName: text().notNull(),
    hash: text(),
    settingsAt: at(),
    tableCount: integer(),
    createdAt: createdAt(),
  },
  (t) => [
    index("fdw_builds_database_name_created_at_idx").on(t.databaseName, t.createdAt),
    index("fdw_builds_database_id_idx").on(t.databaseId),
    references("fdw_builds_database_id_fkey", t.databaseId, databases.id, "set null"),
    oneOf("fdw_builds", "action", fdwActions),
  ],
);

/**
 * A saved query run every `intervalMinutes` by the `alert-check` job, triggered when it answers
 * rows or none, as `triggerWhen` says. `state` is how its last run went, `null` until it first
 * runs, and goes back to `null` when its query or condition changes. Who sees it and who can
 * change it go as for a saved query, and so does what happens to it when its owner is deleted;
 * a public one runs only public queries. Like a saved query, it's in a folder of alerts of its
 * scope, or at the top. Deleting its query deletes it.
 */
export const alerts = snakeCase.table(
  "alerts",
  {
    id: id(),
    name: text().notNull(),
    scope: text({ enum: queryScopes }).notNull().default("private"),
    savedQueryId: uuid().notNull(),
    intervalMinutes: integer().notNull(),
    triggerWhen: text({ enum: alertConditions }).notNull(),
    state: text({ enum: alertStates }),
    lastRunAt: at(),
    lastError: text(),
    folderId: uuid(),
    ownerId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("alerts_owner_id_idx").on(t.ownerId),
    index("alerts_saved_query_id_idx").on(t.savedQueryId),
    index("alerts_folder_id_idx").on(t.folderId),
    references("alerts_owner_id_fkey", t.ownerId, users.id, "set null"),
    references("alerts_folder_id_fkey", t.folderId, folders.id, "set null"),
    references("alerts_saved_query_id_fkey", t.savedQueryId, savedQueries.id, "cascade"),
    oneOf("alerts", "scope", queryScopes),
    oneOf("alerts", "trigger_when", alertConditions),
    oneOf("alerts", "state", alertStates),
    check(
      "alerts_interval_minutes_check",
      sql.raw(`interval_minutes IN (${alertIntervals.join(", ")})`),
    ),
  ],
);

/**
 * Each time an alert's state changed: it triggered, resolved or its query started failing, with
 * how many rows it answered, up to the row cap (`truncated` past it), or the error. Only grows,
 * and goes with its alert.
 */
export const alertEvents = snakeCase.table(
  "alert_events",
  {
    id: id(),
    alertId: uuid().notNull(),
    kind: text({ enum: alertEventKinds }).notNull(),
    rowCount: integer(),
    truncated: boolean().notNull().default(false),
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("alert_events_alert_id_created_at_idx").on(t.alertId, t.createdAt),
    index("alert_events_created_at_idx").on(t.createdAt),
    references("alert_events_alert_id_fkey", t.alertId, alerts.id, "cascade"),
    oneOf("alert_events", "kind", alertEventKinds),
  ],
);

/** Every table of pg_select1's own database. */
export const tables = {
  users,
  sessions,
  accounts,
  verifications,
  databases,
  folders,
  savedQueries,
  savedQueryRevisions,
  dashboards,
  dashboardItems,
  settings,
  fdwBuilds,
  alerts,
  alertEvents,
};

/** The relations `db.query` follows, as in `with: { owner: true }`. */
export const relations = defineRelations(tables, (r) => ({
  folders: {
    owner: r.one.users({ from: r.folders.ownerId, to: r.users.id }),
  },
  savedQueries: {
    owner: r.one.users({ from: r.savedQueries.ownerId, to: r.users.id }),
    database: r.one.databases({ from: r.savedQueries.databaseId, to: r.databases.id }),
  },
  savedQueryRevisions: {
    user: r.one.users({ from: r.savedQueryRevisions.userId, to: r.users.id }),
  },
  dashboards: {
    owner: r.one.users({ from: r.dashboards.ownerId, to: r.users.id }),
  },
  alerts: {
    owner: r.one.users({ from: r.alerts.ownerId, to: r.users.id }),
    savedQuery: r.one.savedQueries({
      from: r.alerts.savedQueryId,
      to: r.savedQueries.id,
      optional: false,
    }),
  },
  alertEvents: {
    alert: r.one.alerts({ from: r.alertEvents.alertId, to: r.alerts.id, optional: false }),
  },
}));
