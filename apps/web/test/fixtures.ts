import {
  type Alert,
  ALERT_EVENT_LIMIT,
  type AlertEvent,
  createAlertRequest,
  updateAlertRequest,
  type Database,
  createDatabaseRequest,
  createDashboardRequest,
  createFolderRequest,
  type Folder,
  updateFolderRequest,
  type Dashboard,
  type DashboardItemInput,
  type DashboardSummary,
  type FdwOverview,
  updateDashboardRequest,
  createSavedQueryRequest,
  type SavedQuery,
  type SavedQueryRevision,
  updateSavedQueryRequest,
  type TableRows,
  type TableStructure,
  type TargetCatalog,
  type TargetFunction,
  type TargetTable,
  inviteUserRequest,
  type Me,
  type QueryResult,
  updateMeRequest,
  updateUserRequest,
  updateDatabaseRequest,
  type User,
  type Settings,
  markActivitySeenRequest,
  type UnreadActivity,
  updateSettingsRequest,
} from "@pg_select1/shared";
import { http, HttpResponse } from "msw";

/** The admin tests and stories are signed in as by default. */
export const admin: Me = {
  id: "0199a1b2-0000-7000-8000-000000000001",
  email: "ada@example.com",
  name: "Ada Admin",
  role: "admin",
  theme: "system",
};

/** A viewer, for a test or story signed in as someone who isn't an admin. */
export const viewer: Me = {
  id: "0199a1b2-0000-7000-8000-000000000003",
  email: "vic@example.com",
  name: "Vic Viewer",
  role: "viewer",
  theme: "system",
};

/** The users `GET /api/users` answers by default: the admin, an editor, and someone invited. */
export const users: User[] = [
  { ...admin, status: "active", createdAt: "2026-01-01T09:00:00.000Z" },
  {
    id: "0199a1b2-0000-7000-8000-000000000002",
    email: "eddie@example.com",
    name: "Eddie Editor",
    role: "editor",
    status: "active",
    createdAt: "2026-01-02T09:00:00.000Z",
  },
  {
    ...viewer,
    status: "invited",
    createdAt: "2026-01-03T09:00:00.000Z",
  },
];

/** The set-password link the fake API makes. */
export const link = {
  url: "http://localhost:5190/set-password?token=fake-token",
  expiresAt: "2026-01-10T09:00:00.000Z",
};

/** The databases `GET /api/databases` answers by default: one visible, one hidden. */
export const databases: Database[] = [
  {
    id: "0199a1b2-0000-7000-8000-0000000000c1",
    name: "billing",
    host: "billing.internal",
    port: 5432,
    fdwHostOverride: null,
    fdwPortOverride: null,
    dbname: "billing",
    username: "reader",
    hasPassword: true,
    sslMode: "verify-full",
    visible: false,
    createdAt: "2026-01-02T09:00:00.000Z",
    updatedAt: "2026-01-02T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000c2",
    name: "shop",
    host: "localhost",
    port: 5432,
    fdwHostOverride: null,
    fdwPortOverride: null,
    dbname: "shop",
    username: "postgres",
    hasPassword: true,
    sslMode: "disable",
    visible: true,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
  },
];

/** The tables `GET /api/explore/databases/:id/tables` answers for any database. */
export const tables: TargetTable[] = [
  { schema: "public", name: "customers", kind: "table" },
  { schema: "public", name: "orders", kind: "table" },
  { schema: "public", name: "recent_customers", kind: "view" },
  { schema: "reporting", name: "daily_sales", kind: "materialized view" },
  { schema: "reporting", name: "open_orders", kind: "view" },
];

/** The functions `GET /api/explore/databases/:id/tables` answers beside its tables. */
export const functions: TargetFunction[] = [
  { schema: "public", name: "order_total", arguments: "order_id bigint" },
];

/** What `GET /api/explore/databases/:id/catalog` answers: {@link tables}, with columns. */
export const catalog: TargetCatalog = {
  tables: tables.map((t) => ({
    ...t,
    columns:
      t.name === "customers"
        ? [
            { name: "id", type: "bigint" },
            { name: "email", type: "text" },
            { name: "name", type: "character varying(80)" },
            { name: "created_at", type: "timestamp with time zone" },
          ]
        : t.name === "orders"
          ? [
              { name: "id", type: "bigint" },
              { name: "customer_id", type: "bigint" },
              { name: "total", type: "numeric(10,2)" },
            ]
          : [{ name: "id", type: "bigint" }],
  })),
  functions,
};

/**
 * What `GET /api/explore/fdw` answers: shop, with {@link catalog}'s tables, read by multi-database
 * queries, and billing left out, hidden.
 */
export const fdwOverview: Extract<FdwOverview, { available: true }> = {
  available: true,
  databases: [{ id: "0199a1b2-0000-7000-8000-0000000000c2", name: "shop", tables: catalog.tables }],
  leftOut: [
    {
      id: "0199a1b2-0000-7000-8000-0000000000c1",
      name: "billing",
      reason: "It's hidden, and only visible databases are queried together.",
    },
  ],
};

/** What `GET /api/explore/databases/:id/function` answers for any function: order_total's. */
export const orderTotalDefinition = `CREATE OR REPLACE FUNCTION public.order_total(order_id bigint)
 RETURNS numeric
 LANGUAGE sql
AS $function$ SELECT sum(price) FROM order_items WHERE order_items.order_id = order_total.order_id $function$
`;

/** A table's rows: the customers'. */
export const customerRows: TableRows = {
  columns: [
    { name: "id", type: "bigint" },
    { name: "email", type: "text" },
    { name: "name", type: "character varying(80)" },
    { name: "created_at", type: "timestamp with time zone" },
  ],
  rows: [
    ["1", "ada@example.com", "Ada Lovelace", "2026-01-02 09:00:00+00"],
    ["2", "grace@example.com", "Grace Hopper", "2026-01-03 10:30:00+00"],
    ["3", "alan@example.com", null, "2026-01-04 11:45:00+00"],
  ],
  truncated: false,
  rowCap: 200,
};

/**
 * What `GET /api/explore/databases/:id/structure` answers for any table: how the customers'
 * table is made.
 */
export const customerStructure: TableStructure = {
  schema: "public",
  name: "customers",
  kind: "table",
  comment: "Everyone who has signed up",
  rowEstimate: 1234,
  size: "248 kB",
  columns: [
    {
      name: "id",
      type: "bigint",
      notNull: true,
      default: "generated always as identity",
      primaryKey: true,
      comment: null,
    },
    {
      name: "created_at",
      type: "timestamp with time zone",
      notNull: true,
      default: "now()",
      primaryKey: false,
      comment: null,
    },
    { name: "email", type: "text", notNull: true, default: null, primaryKey: false, comment: null },
    {
      name: "name",
      type: "character varying(80)",
      notNull: false,
      default: null,
      primaryKey: false,
      comment: "As they'd like to be called",
    },
  ],
  constraints: [
    { name: "customers_pkey", type: "primary key", definition: "PRIMARY KEY (id)" },
    { name: "customers_email_key", type: "unique", definition: "UNIQUE (email)" },
    {
      name: "customers_email_check",
      type: "check",
      definition: "CHECK (email ~~ '%@%'::text)",
    },
  ],
  indexes: [
    {
      name: "customers_pkey",
      definition: "CREATE UNIQUE INDEX customers_pkey ON public.customers USING btree (id)",
      primary: true,
      unique: true,
      valid: true,
      size: "48 kB",
    },
    {
      name: "customers_email_key",
      definition: "CREATE UNIQUE INDEX customers_email_key ON public.customers USING btree (email)",
      primary: false,
      unique: true,
      valid: true,
      size: "64 kB",
    },
    {
      name: "customers_created_at",
      definition: "CREATE INDEX customers_created_at ON public.customers USING btree (created_at)",
      primary: false,
      unique: false,
      valid: false,
      size: "8192 bytes",
    },
  ],
  triggers: [
    {
      name: "customers_audit",
      definition:
        "CREATE TRIGGER customers_audit AFTER INSERT OR UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION audit.log_change()",
      enabled: true,
    },
    {
      name: "customers_touch",
      definition:
        "CREATE TRIGGER customers_touch BEFORE UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION touch_updated_at()",
      enabled: false,
    },
  ],
  referencedBy: [
    {
      name: "orders_customer_id_fkey",
      schema: "public",
      table: "orders",
      definition: "FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE",
    },
  ],
  definition: null,
  partitionKey: null,
  partitions: [],
};

/** What `POST /api/explore/databases/:id/query` answers for any query: the customers' rows. */
export const queryRows: QueryResult = { ...customerRows, durationMs: 12 };

/** What the Daily signups saved query answers, for a chart of it: new customers on each day. */
export const signupRows: QueryResult = {
  columns: [
    { name: "day", type: "date" },
    { name: "count", type: "bigint" },
  ],
  rows: [
    ["2026-01-02", "4"],
    ["2026-01-03", "7"],
    ["2026-01-04", "5"],
  ],
  truncated: false,
  rowCap: 200,
  durationMs: 8,
};

/**
 * The saved queries `GET /api/saved-queries` answers by default, by name: a public one on shop,
 * the admin's own private one, and an editor's public one whose database was deleted.
 */
export const savedQueries: SavedQuery[] = [
  {
    id: "0199a1b2-0000-7000-8000-0000000000a1",
    name: "Daily signups",
    description: "New customers per day, oldest first",
    sql: "select date_trunc('day', created_at) as day, count(*)\nfrom customers\ngroup by 1\norder by 1",
    scope: "public",
    fdw: false,
    database: { id: "0199a1b2-0000-7000-8000-0000000000c2", name: "shop" },
    display: { type: "table" },
    folderId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-05T09:00:00.000Z",
    updatedAt: "2026-01-06T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000a2",
    name: "Open orders",
    description: null,
    sql: "select * from reporting.open_orders",
    scope: "private",
    fdw: false,
    database: { id: "0199a1b2-0000-7000-8000-0000000000c2", name: "shop" },
    display: { type: "table" },
    folderId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-05T10:00:00.000Z",
    updatedAt: "2026-01-05T10:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000a3",
    name: "Unpaid invoices",
    description: "Invoices sent more than 30 days ago that nobody has paid",
    sql: "select * from invoices where paid_at is null and sent_at < now() - interval '30 days'",
    scope: "public",
    fdw: false,
    database: null,
    display: { type: "table" },
    folderId: null,
    owner: { id: "0199a1b2-0000-7000-8000-000000000002", name: "Eddie Editor" },
    canEdit: true,
    createdAt: "2026-01-04T09:00:00.000Z",
    updatedAt: "2026-01-04T09:00:00.000Z",
  },
];

/**
 * The history `GET /api/saved-queries/:id/revisions` answers for "Daily signups", newest first:
 * its SQL changed by an editor, and what the admin saved it as, its description and sharing
 * included. Every other query has none.
 */
export const savedQueryRevisions: SavedQueryRevision[] = [
  {
    id: "0199a1b2-0000-7000-8000-0000000000e4",
    field: "sql",
    value: savedQueries[0]?.sql ?? "",
    user: { id: "0199a1b2-0000-7000-8000-000000000002", name: "Eddie Editor" },
    createdAt: "2026-01-06T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000e3",
    field: "scope",
    value: "public",
    user: { id: admin.id, name: admin.name },
    createdAt: "2026-01-05T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000e2",
    field: "description",
    value: "New customers per day, oldest first",
    user: { id: admin.id, name: admin.name },
    createdAt: "2026-01-05T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000e1",
    field: "name",
    value: "Daily signups",
    user: { id: admin.id, name: admin.name },
    createdAt: "2026-01-05T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000e0",
    field: "sql",
    value: "select created_at::date as day, count(*)\nfrom customers\ngroup by 1",
    user: { id: admin.id, name: admin.name },
    createdAt: "2026-01-05T09:00:00.000Z",
  },
];

/**
 * A multi-database query, which runs on every database at once and so has none of its own, for
 * a test or story to add to {@link savedQueries}.
 */
export const multiDatabaseQuery: SavedQuery = {
  id: "0199a1b2-0000-7000-8000-0000000000a4",
  name: "Orders by status",
  description: "Shop's orders, read through postgres_fdw",
  sql: "select status, count(*)\nfrom shop__public.orders\ngroup by 1",
  scope: "public",
  fdw: true,
  database: null,
  display: { type: "table" },
  folderId: null,
  owner: { id: admin.id, name: admin.name },
  canEdit: true,
  createdAt: "2026-01-05T11:00:00.000Z",
  updatedAt: "2026-01-05T11:00:00.000Z",
};

// A dashboard's queries and titles as the API answers them, each query from the saved queries
// above by id, and as someone else's private query for any other.
function itemsOf(items: DashboardItemInput[], prefix: string): Dashboard["items"] {
  return items.map(({ savedQueryId, title }, index) =>
    savedQueryId
      ? {
          kind: "query",
          id: `${prefix}${index}`,
          savedQueryId,
          savedQuery: savedQueries.find((q) => q.id === savedQueryId) ?? null,
        }
      : { kind: "title", id: `${prefix}${index}`, title: title ?? "" },
  );
}

// How many queries are among `items`, titles aside.
function queryCount(items: DashboardItemInput[]): number {
  return items.filter((item) => item.savedQueryId).length;
}

/**
 * The dashboards `GET /api/dashboards/:id` answers by default, by title: a public one with two
 * saved queries and someone else's private one, and the admin's own empty one.
 */
export const dashboards: Dashboard[] = [
  {
    id: "0199a1b2-0000-7000-8000-0000000000d1",
    name: "Shop overview",
    description: "How the shop's doing: who signs up, and what's waiting to ship",
    scope: "public",
    itemCount: 3,
    refreshMinutes: null,
    folderId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-08T09:00:00.000Z",
    updatedAt: "2026-01-08T09:00:00.000Z",
    items: itemsOf(
      [
        { savedQueryId: "0199a1b2-0000-7000-8000-0000000000a1" },
        { savedQueryId: "0199a1b2-0000-7000-8000-0000000000a2" },
        { savedQueryId: "0199a1b2-0000-7000-8000-0000000000af" },
      ],
      "0199a1b2-0000-7000-8000-00000000010",
    ),
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000d2",
    name: "Weekly review",
    description: null,
    scope: "private",
    itemCount: 0,
    refreshMinutes: null,
    folderId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-09T09:00:00.000Z",
    updatedAt: "2026-01-09T09:00:00.000Z",
    items: [],
  },
];

/** The dashboards `GET /api/dashboards` answers by default, as summaries. */
export const dashboardSummaries: DashboardSummary[] = dashboards.map(
  ({ items: _items, ...summary }) => summary,
);

/**
 * The folders `GET /api/folders` answers by default, by name, each empty: for queries, a public
 * one with another in it and the admin's own private one; for dashboards and for alerts, a
 * public one each.
 */
export const folders: Folder[] = [
  {
    id: "0199a1b2-0000-7000-8000-0000000000f1",
    name: "Finance",
    kind: "query",
    scope: "public",
    parentId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-03T09:00:00.000Z",
    updatedAt: "2026-01-03T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000f2",
    name: "Month end",
    kind: "query",
    scope: "public",
    parentId: "0199a1b2-0000-7000-8000-0000000000f1",
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-03T10:00:00.000Z",
    updatedAt: "2026-01-03T10:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000f3",
    name: "Scratch",
    kind: "query",
    scope: "private",
    parentId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-03T11:00:00.000Z",
    updatedAt: "2026-01-03T11:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000f4",
    name: "Teams",
    kind: "dashboard",
    scope: "public",
    parentId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-03T12:00:00.000Z",
    updatedAt: "2026-01-03T12:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-0000000000f5",
    name: "Billing",
    kind: "alert",
    scope: "public",
    parentId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-03T13:00:00.000Z",
    updatedAt: "2026-01-03T13:00:00.000Z",
  },
];

/**
 * The alerts `GET /api/alerts` answers by default, by name: the admin's own private one, which
 * triggered, and a public one on someone else's query, whose query failed.
 */
export const alerts: Alert[] = [
  {
    id: "0199a1b2-0000-7000-8000-000000000201",
    name: "New signups",
    scope: "private",
    savedQueryId: "0199a1b2-0000-7000-8000-0000000000a1",
    savedQuery: { id: "0199a1b2-0000-7000-8000-0000000000a1", name: "Daily signups" },
    intervalMinutes: 15,
    triggerWhen: "rows",
    state: "triggered",
    lastRunAt: "2026-01-10T09:15:00.000Z",
    lastError: null,
    folderId: null,
    owner: { id: admin.id, name: admin.name },
    canEdit: true,
    createdAt: "2026-01-09T09:00:00.000Z",
    updatedAt: "2026-01-09T09:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-000000000202",
    name: "Unpaid invoices",
    scope: "public",
    savedQueryId: "0199a1b2-0000-7000-8000-0000000000a3",
    savedQuery: {
      id: "0199a1b2-0000-7000-8000-0000000000a3",
      name: "Unpaid invoices",
    },
    intervalMinutes: 1440,
    triggerWhen: "rows",
    state: "error",
    lastRunAt: "2026-01-10T00:00:00.000Z",
    lastError: 'relation "invoices" does not exist',
    folderId: null,
    owner: { id: "0199a1b2-0000-7000-8000-000000000002", name: "Eddie Editor" },
    canEdit: true,
    createdAt: "2026-01-08T09:00:00.000Z",
    updatedAt: "2026-01-08T09:00:00.000Z",
  },
];

/** What `GET /api/alert-events` answers by default, newest first. */
export const alertEvents: AlertEvent[] = [
  {
    id: "0199a1b2-0000-7000-8000-000000000213",
    alert: { id: "0199a1b2-0000-7000-8000-000000000201", name: "New signups", scope: "private" },
    savedQuery: { id: "0199a1b2-0000-7000-8000-0000000000a1", name: "Daily signups" },
    kind: "triggered",
    rowCount: 3,
    truncated: false,
    error: null,
    createdAt: "2026-01-10T09:15:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-000000000212",
    alert: { id: "0199a1b2-0000-7000-8000-000000000202", name: "Unpaid invoices", scope: "public" },
    savedQuery: {
      id: "0199a1b2-0000-7000-8000-0000000000a3",
      name: "Unpaid invoices",
    },
    kind: "error",
    rowCount: null,
    truncated: false,
    error: 'relation "invoices" does not exist',
    createdAt: "2026-01-10T00:00:00.000Z",
  },
  {
    id: "0199a1b2-0000-7000-8000-000000000211",
    alert: { id: "0199a1b2-0000-7000-8000-000000000201", name: "New signups", scope: "private" },
    savedQuery: { id: "0199a1b2-0000-7000-8000-0000000000a1", name: "Daily signups" },
    kind: "resolved",
    rowCount: 0,
    truncated: false,
    error: null,
    createdAt: "2026-01-09T18:00:00.000Z",
  },
];

/**
 * Answers `GET /api/alert-events` with `count` events, made from {@link alertEvents} an hour
 * apart, a page at a time as the API does, for `server.use()` or `msw.use()`. Its cursors are
 * where the next page starts in them.
 */
export function manyAlertEvents(count: number) {
  const events = Array.from({ length: count }, (_, index): AlertEvent => {
    const event = alertEvents[index % alertEvents.length]!;
    return {
      ...event,
      id: `0199a1b2-0000-7000-8000-${String(index).padStart(12, "0")}`,
      createdAt: new Date(Date.parse("2026-01-10T09:15:00.000Z") - index * 3_600_000).toISOString(),
    };
  });
  return http.get("/api/alert-events", ({ request }) => {
    const params = new URL(request.url).searchParams;
    const start = Number(params.get("before") ?? 0);
    const end = Math.min(start + Number(params.get("limit") ?? ALERT_EVENT_LIMIT), count);
    return HttpResponse.json({
      events: events.slice(start, end),
      next: end < count ? String(end) : null,
    });
  });
}

/**
 * What `GET /api/alert-events/unread` answers by default: the newest of {@link alertEvents} is
 * new, the others were seen.
 */
export const unread: UnreadActivity = { count: 1, seenAt: "2026-01-10T06:00:00.000Z" };

/** pg_select1's settings as `GET /api/settings` answers them by default: the defaults. */
export const settings: Settings = { catalogRefreshMinutes: 15 };

/** Answers `GET /api/me` as nobody signed in, for `server.use()` or `msw.use()`. */
export const signedOut = http.get("/api/me", () =>
  HttpResponse.json({ error: "Sign in first" }, { status: 401 }),
);

/** The API as tests and stories see it by default: everything up, and signed in as an admin. */
export const handlers = [
  http.get("/api/me", () => HttpResponse.json(admin)),
  http.post("/api/auth/sign-in/email", () => HttpResponse.json({ redirect: false, token: "t" })),
  http.post("/api/auth/sign-out", () => HttpResponse.json({ success: true })),
  http.patch("/api/me", async ({ request }) => {
    const changes = updateMeRequest.parse(await request.json());
    return HttpResponse.json({ ...admin, ...changes });
  }),
  http.post("/api/auth/reset-password", () => HttpResponse.json({ status: true })),
  http.post("/api/auth/change-password", () => HttpResponse.json({ token: "t2", user: admin })),
  http.get("/api/users", () => HttpResponse.json({ users })),
  http.post("/api/users", async ({ request }) => {
    const body = inviteUserRequest.parse(await request.json());
    const user: User = {
      id: "0199a1b2-0000-7000-8000-000000000004",
      ...body,
      status: "invited",
      createdAt: "2026-01-04T09:00:00.000Z",
    };
    return HttpResponse.json({ user, link }, { status: 201 });
  }),
  http.patch("/api/users/:id", async ({ params, request }) => {
    const existing = users.find((u) => u.id === params.id);
    if (!existing) return HttpResponse.json({ error: "There's no such user" }, { status: 404 });
    const changes = updateUserRequest.parse(await request.json());
    return HttpResponse.json({ ...existing, ...changes });
  }),
  http.delete("/api/users/:id", () => new HttpResponse(null, { status: 204 })),
  http.post("/api/users/:id/set-password-link", () => HttpResponse.json(link)),
  http.get("/api/explore/databases", () =>
    HttpResponse.json({ databases: databases.map(({ id, name }) => ({ id, name })) }),
  ),
  http.get("/api/explore/databases/:id/tables", () => HttpResponse.json({ tables, functions })),
  http.get("/api/explore/databases/:id/function", () =>
    HttpResponse.json({ definition: orderTotalDefinition }),
  ),
  http.get("/api/explore/databases/:id/catalog", () => HttpResponse.json(catalog)),
  http.get("/api/explore/databases/:id/structure", () => HttpResponse.json(customerStructure)),
  http.post("/api/explore/databases/:id/query", () => HttpResponse.json(queryRows)),
  http.get("/api/explore/fdw", () => HttpResponse.json(fdwOverview)),
  http.post("/api/explore/fdw-query", () => HttpResponse.json(queryRows)),
  http.get("/api/folders", () => HttpResponse.json({ folders })),
  http.post("/api/folders", async ({ request }) => {
    const body = createFolderRequest.parse(await request.json());
    const created: Folder = {
      id: "0199a1b2-0000-7000-8000-0000000000f9",
      ...body,
      owner: { id: admin.id, name: admin.name },
      canEdit: true,
      createdAt: "2026-01-11T09:00:00.000Z",
      updatedAt: "2026-01-11T09:00:00.000Z",
    };
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch("/api/folders/:id", async ({ params, request }) => {
    const existing = folders.find((f) => f.id === params.id);
    if (!existing) return HttpResponse.json({ error: "There's no such folder" }, { status: 404 });
    const { name, parentId } = updateFolderRequest.parse(await request.json());
    return HttpResponse.json({
      ...existing,
      name: name ?? existing.name,
      parentId: parentId === undefined ? existing.parentId : parentId,
      updatedAt: "2026-01-11T09:00:00.000Z",
    });
  }),
  http.delete("/api/folders/:id", () => new HttpResponse(null, { status: 204 })),
  http.get("/api/saved-queries", () => HttpResponse.json({ savedQueries })),
  http.get("/api/saved-queries/:id", ({ params }) => {
    const found = [...savedQueries, multiDatabaseQuery].find((q) => q.id === params.id);
    if (!found) return HttpResponse.json({ error: "There's no such saved query" }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.post("/api/saved-queries", async ({ request }) => {
    const { databaseId, description, ...body } = createSavedQueryRequest.parse(
      await request.json(),
    );
    const database = databases.find((d) => d.id === databaseId);
    const created: SavedQuery = {
      id: "0199a1b2-0000-7000-8000-0000000000a9",
      ...body,
      description: description ?? null,
      database: database ? { id: database.id, name: database.name } : null,
      owner: { id: admin.id, name: admin.name },
      canEdit: true,
      createdAt: "2026-01-07T09:00:00.000Z",
      updatedAt: "2026-01-07T09:00:00.000Z",
    };
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch("/api/saved-queries/:id", async ({ params, request }) => {
    const existing = [...savedQueries, multiDatabaseQuery].find((q) => q.id === params.id);
    if (!existing) {
      return HttpResponse.json({ error: "There's no such saved query" }, { status: 404 });
    }
    const { databaseId, ...changes } = updateSavedQueryRequest.parse(await request.json());
    const database = databases.find((d) => d.id === databaseId);
    return HttpResponse.json({
      ...existing,
      ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
      ...(changes.fdw && { database: null }),
      ...(database && { database: { id: database.id, name: database.name } }),
      updatedAt: "2026-01-07T09:00:00.000Z",
    });
  }),
  http.get("/api/saved-queries/:id/revisions", ({ params }) =>
    HttpResponse.json({
      revisions: params.id === savedQueries[0]?.id ? savedQueryRevisions : [],
    }),
  ),
  http.post("/api/saved-queries/:id/revisions/:revisionId/restore", ({ params }) => {
    const existing = [...savedQueries, multiDatabaseQuery].find((q) => q.id === params.id);
    const revision = savedQueryRevisions.find((r) => r.id === params.revisionId);
    if (!existing || !revision) {
      return HttpResponse.json(
        { error: "There's no such revision of this query" },
        { status: 404 },
      );
    }
    return HttpResponse.json({
      ...existing,
      [revision.field]: revision.value,
      updatedAt: "2026-01-07T09:00:00.000Z",
    });
  }),
  http.delete("/api/saved-queries/:id", () => new HttpResponse(null, { status: 204 })),
  http.get("/api/dashboards", () => HttpResponse.json({ dashboards: dashboardSummaries })),
  http.get("/api/dashboards/:id", ({ params }) => {
    const found = dashboards.find((d) => d.id === params.id);
    if (!found) return HttpResponse.json({ error: "There's no such dashboard" }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.post("/api/dashboards", async ({ request }) => {
    const { description, items, ...body } = createDashboardRequest.parse(await request.json());
    const created: Dashboard = {
      id: "0199a1b2-0000-7000-8000-0000000000d9",
      ...body,
      description: description ?? null,
      itemCount: queryCount(items),
      owner: { id: admin.id, name: admin.name },
      canEdit: true,
      createdAt: "2026-01-10T09:00:00.000Z",
      updatedAt: "2026-01-10T09:00:00.000Z",
      items: itemsOf(items, "0199a1b2-0000-7000-8000-00000000020"),
    };
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch("/api/dashboards/:id", async ({ params, request }) => {
    const existing = dashboards.find((d) => d.id === params.id);
    if (!existing) {
      return HttpResponse.json({ error: "There's no such dashboard" }, { status: 404 });
    }
    const { items, ...changes } = updateDashboardRequest.parse(await request.json());
    return HttpResponse.json({
      ...existing,
      ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
      ...(items && {
        items: itemsOf(items, "0199a1b2-0000-7000-8000-00000000030"),
        itemCount: queryCount(items),
      }),
      updatedAt: "2026-01-10T09:00:00.000Z",
    });
  }),
  http.delete("/api/dashboards/:id", () => new HttpResponse(null, { status: 204 })),
  http.get("/api/alerts", ({ request }) => {
    const savedQueryId = new URL(request.url).searchParams.get("savedQueryId");
    return HttpResponse.json({
      alerts: savedQueryId ? alerts.filter((a) => a.savedQueryId === savedQueryId) : alerts,
    });
  }),
  http.post("/api/alerts", async ({ request }) => {
    const body = createAlertRequest.parse(await request.json());
    const query = savedQueries.find((q) => q.id === body.savedQueryId);
    const created: Alert = {
      id: "0199a1b2-0000-7000-8000-000000000209",
      ...body,
      savedQuery: query ? { id: query.id, name: query.name } : null,
      state: null,
      lastRunAt: null,
      lastError: null,
      owner: { id: admin.id, name: admin.name },
      canEdit: true,
      createdAt: "2026-01-10T09:00:00.000Z",
      updatedAt: "2026-01-10T09:00:00.000Z",
    };
    return HttpResponse.json(created, { status: 201 });
  }),
  http.patch("/api/alerts/:id", async ({ params, request }) => {
    const existing = alerts.find((a) => a.id === params.id);
    if (!existing) return HttpResponse.json({ error: "There's no such alert" }, { status: 404 });
    const changes = updateAlertRequest.parse(await request.json());
    return HttpResponse.json({ ...existing, ...changes, updatedAt: "2026-01-10T09:00:00.000Z" });
  }),
  http.delete("/api/alerts/:id", () => new HttpResponse(null, { status: 204 })),
  http.get("/api/alert-events", () => HttpResponse.json({ events: alertEvents, next: null })),
  http.get("/api/alert-events/unread", () => HttpResponse.json(unread)),
  http.post("/api/alert-events/seen", async ({ request }) => {
    const { at } = markActivitySeenRequest.parse(await request.json());
    return HttpResponse.json({ count: 0, seenAt: at } satisfies UnreadActivity);
  }),
  http.get("/api/databases", () => HttpResponse.json({ databases })),
  http.post("/api/databases", async ({ request }) => {
    const { password, fdwHostOverride, fdwPortOverride, ...body } = createDatabaseRequest.parse(
      await request.json(),
    );
    const created: Database = {
      id: "0199a1b2-0000-7000-8000-0000000000c9",
      ...body,
      fdwHostOverride: fdwHostOverride ?? null,
      fdwPortOverride: fdwPortOverride ?? null,
      hasPassword: password !== undefined,
      createdAt: "2026-01-04T09:00:00.000Z",
      updatedAt: "2026-01-04T09:00:00.000Z",
    };
    return HttpResponse.json(created, { status: 201 });
  }),
  http.post("/api/databases/test", () =>
    HttpResponse.json({ ok: true, serverVersion: "17.2", latencyMs: 12 }),
  ),
  http.patch("/api/databases/:id", async ({ params, request }) => {
    const existing = databases.find((d) => d.id === params.id);
    if (!existing) {
      return HttpResponse.json({ error: "There's no such database" }, { status: 404 });
    }
    const { password, ...changes } = updateDatabaseRequest.parse(await request.json());
    return HttpResponse.json({
      ...existing,
      ...changes,
      hasPassword: existing.hasPassword || password !== undefined,
    });
  }),
  http.delete("/api/databases/:id", () => new HttpResponse(null, { status: 204 })),
  http.post("/api/databases/:id/test", () =>
    HttpResponse.json({ ok: true, serverVersion: "17.2", latencyMs: 12 }),
  ),
  http.get("/api/settings", () => HttpResponse.json(settings)),
  http.patch("/api/settings", async ({ request }) => {
    const changes = updateSettingsRequest.parse(await request.json());
    return HttpResponse.json({ ...settings, ...changes });
  }),
];
