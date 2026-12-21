# Stack

Every language, tool, library, service and approach pg_select1 uses, and where each lives. pg_select1 is an open-source tool people run themselves, on a laptop or a server, so it needs nothing but Postgres to run. It explores and alerts on PostgreSQL databases only. fdw queries, across every database at once, need the postgres_fdw extension on pg_select1's server, which most hosts have.

> **Status:** the skeleton is in place: the workspaces, tooling, local stack, Docker image and executable, with a health check end to end. Modules and files that don't exist yet are listed where they will go. Not set up yet: the sample target Postgres (it comes with the explorer) and the Claude Code `Stop` hook.

## At a glance

```mermaid
flowchart LR
  browser["Browser"]
  subgraph pg_select1["pg_select1 (one container, or one binary)"]
    web["web app<br/>React + Vite<br/>served as static files"]
    api["API<br/>Bun, Hono + pg-boss"]
  end
  meta[("pg_select1's own database<br/>PostgreSQL<br/>Drizzle owns public")]
  fdw[("pg_select1_fdw<br/>same server, postgres_fdw<br/>foreign tables only")]
  targets[("Your databases<br/>PostgreSQL<br/>read-only by default")]
  notify["Notifications<br/>Slack, webhooks"]

  browser --> web
  browser -- "HTTPS, session cookie" --> api
  api -- "Drizzle, as select1" --> meta
  api -- "one database: pg, a pool per database" --> targets
  api -- "fdw: pg, as select1_query" --> fdw
  fdw -- "postgres_fdw, a foreign server per database" --> targets
  api --> notify
```

Two kinds of database, kept apart throughout:

- **pg_select1's own database** holds its users, databases, saved queries, dashboards, alerts and alert runs, which Drizzle's schema owns in `public`, pg-boss's jobs and schedules, which pg-boss owns in `pgboss`, and the migrations applied, which drizzle-orm's migrator keeps in `drizzle`. fdw queries' foreign servers and foreign tables are in a database of their own on the same server, `pg_select1_fdw`, never in this one.
- **Your databases** are the ones people explore and alert on. A query runs directly on the database picked with `pg`, or, with the fdw flag, on all of them at once in `pg_select1_fdw`, through postgres_fdw. pg_select1 never uses Drizzle on them, never migrates them, and writes to them only when a database is explicitly marked writable.

[`queries.md`](queries.md) has the design: how a query's databases pick its path, the names, the roles, and how the safety rules hold on each path.

## Languages

| What                   | Where                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript (7, strict) | Everything: apps, shared package, tests, stories, config, and the Drizzle schema (`apps/backend/src/schema.ts`). `noUncheckedIndexedAccess` and `verbatimModuleSyntax` are on.                          |
| TSX (React)            | The web app.                                                                                                                                                                                            |
| SQL                    | Migrations in `apps/backend/migrations/`, the catalog queries that introspect target databases, the DDL that sets up a database's foreign server and foreign tables in `pg_select1_fdw`, test fixtures. |
| CSS (Tailwind v4)      | `apps/web/src/index.css`: the theme, with no `tailwind.config`.                                                                                                                                         |
| Markdown + Mermaid     | `docs/`, `README.md`, `AGENTS.md`, and the agent skills.                                                                                                                                                |
| YAML                   | `compose.yaml` (local stack, and the example for self-hosting) and the GitHub Actions workflows.                                                                                                        |

## Runtime, packages and the monorepo

- **Bun**: the runtime for the API, scripts and tests, and the package manager (`bun install`, `bun add`, `bun run`; never npm, yarn or pnpm). `bun.lock` is committed.
- **Bun workspaces**: `apps/*` are shipped, `packages/*` are imported. `bun --filter` runs a script in one or all of them.
- **`bun build --compile`**: builds pg_select1 into a single executable with the web app embedded, for running on a laptop without Docker.

## Repo structure

```
apps/backend     Hono API, jobs, alert evaluation, notifications, the Drizzle schema and migrations
apps/web         The web app: explorer, SQL editor, saved queries, alerts, settings
packages/shared  Zod schemas, types and product constants shared by both apps
docs/            This page, architecture notes and ideas
.agents/         Skills and subagents for AI coding agents, linked from .claude/
```

There's no separate admin UI or landing page: managing users and databases is part of the web app, behind an admin role, and the README is the landing page until there's a docs site.

### `packages/shared`

One `src/index.ts` of Zod schemas for every request and response, the types inferred from them, and the product's constants (alert conditions, channel kinds, limits...). It exports TypeScript source, so there's no build step: the backend and the web app import it directly.

### Backend modules

The API is split by product area into modules in `apps/backend/src/modules/<name>/`. They share one Drizzle schema and one Postgres schema (`public`) in pg_select1's database:

| Module      | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`      | Users and their roles (admin, editor, viewer), invites and set-password links, `pg_select1 user add`, each user's own settings (their theme)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `database`  | The target databases: where they are, their encrypted credentials, whether they're visible to everyone or only to admins, read-only and limits settings, the address pg_select1's database sees them at, connection tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `explore`   | Schema introspection on the target's own catalog (schemas, tables, columns, indexes, constraints), table browsing, ad-hoc queries on one database or, with fdw, on all of them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `folder`    | Folders of saved queries, of dashboards and of alerts, in each other to any depth, private or public for good as they're made, renamed, moved and deleted only once empty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `query`     | Saved queries, how each one's result is shown (a table, a chart of its kind, its columns read from their order, or a number), their history and last results                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `dashboard` | Dashboards: saved queries shown one under another, in order, each as the query says it's shown, private or shared with everyone like a saved query                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `alert`     | Alerts: a saved query run every 5 minutes to every day by the `alert-check` job, triggering when it returns rows or none, private or shared with everyone like a saved query, and their events, kept only when one goes from ok to triggered, back (resolved), or starts failing                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `notify`    | Notification channels (Slack, webhook), deliveries and their retries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `settings`  | pg_select1's settings, which admins change from the Settings page: one row in `settings`, defaults until one is first changed, such as how often the SQL editor's catalog is read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `mcp`       | An MCP server at `POST /api/mcp` (Streamable HTTP, stateless, signed in like the web app) for AI clients, built from every module's `mcp.ts`, with tools that see and change what the user can: `list_databases`, a database's schemas, its tables, 200 at most at a time and searched by name, and how one is made, whether fdw queries work, listing, getting, making, changing and deleting dashboards and alerts, listing alerts' events a page at a time, listing, making, renaming, moving and deleting folders, and listing, getting, making, changing and running saved queries, private ones only, with the folder each query, dashboard and alert is in, with no running of SQL that isn't saved |

Each module has the same shape: `api.ts` (its `endpoints` list), `service.ts` (the logic), `jobs.ts` (its background jobs), `mcp.ts` (its MCP tools), and tests next to each file. `modules/index.ts` registers their endpoints and jobs, and `modules/mcp/server.ts` their MCP tools. Shared plumbing sits in `src/`: `cli.ts` (the command line the executable and image start in: `serve`, the default, `migrate` and `user add`, each migrating first), `app.ts` (the Hono app, and serving it with Bun), `api.ts` (starts the workers and serves, the web app included), `endpoint.ts` (every endpoint says who may call it: `public`, `user` or `admin`), `auth.ts` (Better Auth, at `/api/auth`), `job.ts` (every job names its queue, its handler and, when it runs on its own, its cron schedule), `mcp.ts` (every MCP tool's name, which the tools' descriptions name each other by, and `register`, which takes only those), `jobs.ts` (pg-boss: starting it with the modules' `jobs`, sending to a queue, stopping gracefully), `schema.ts` (pg_select1's tables and relations), `migrate.ts` (applying migrations, and taking over a database Prisma migrated), `crypto.ts`, `ip.ts` (who sent a request, past trusted proxies), `targets.ts` (a `pg` pool per database), `run.ts` (running people's SQL on either path, with its limits), `fdw.ts` (the `pg_select1_fdw` database: setting it up at start-up, the `select1_query` pool, and the DDL for each database's foreign server, user mapping and foreign tables), `db.ts`.

### Web app areas

`apps/web/src/` keeps the app's shell at the root (`main.tsx`, `App.tsx`, `router.tsx`, `ui.tsx`) and everything else in a folder per product area: `explore/`, `editor/`, `queries/`, `dashboards/`, `folders/`, `alerts/`, `databases/`, `settings/`, and `lib/` for what every area uses. shadcn/ui's components are in `components/ui/`.

## Backend

| Tool                     | Used for                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hono 5**               | The HTTP API, and serving the web app's build, on `Bun.serve`. Routes are declared in `endpoints` lists, which apply the sign-in and role guards.                                                                                                                                                                                                                                                                             |
| **Zod 4**                | Validating every request (`parseRequest()`) against `packages/shared`'s schemas.                                                                                                                                                                                                                                                                                                                                              |
| **Drizzle ORM 1.0** (RC) | ORM and migrations for pg_select1's own database, through `pg`. The schema is TypeScript: one `src/schema.ts`, with `defineRelations` for relational queries. `drizzle-kit generate` (`bun run db:generate <name>`) writes a migration into `migrations/`; `pg_select1 serve` applies new ones as it starts (`src/migrate.ts`), from the executable when they're embedded in it. On the release candidate until 1.0.0 is out. |
| **PostgreSQL**           | pg_select1's own database (17 locally). Its tables are in `public`, pg-boss's in `pgboss` and the migrator's in `drizzle`. fdw queries use a second database on the same server, `pg_select1_fdw`.                                                                                                                                                                                                                            |
| **postgres_fdw**         | Optional: fdw queries, on every database at once. In `pg_select1_fdw`, a foreign server and a user mapping for each database, and foreign tables built from its catalog. `pg_select1_fdw` and the extension in it are made beside pg_select1's database by whatever makes that one (`compose.yaml` locally), not by pg_select1 or a migration. Without them, fdw queries are off.                                             |
| **pg** (node-postgres)   | Running people's SQL: directly on a target, from one pool per database, or in pg_select1's database as `select1_query`, from its own pool. Both with `statement_timeout`, read-only transactions, a cursor for the row cap and column type metadata.                                                                                                                                                                          |
| **pg-boss**              | Running alerts on their schedules, sending notifications with retries, and housekeeping, stored in Postgres and run in the API process.                                                                                                                                                                                                                                                                                       |
| **Better Auth**          | Accounts and sessions in pg_select1's own database, with email and password, and OIDC for single sign-on on a server. Sign-up is off: admins invite people, and the invite is a link to Better Auth's reset-password flow. Its tables are in the Drizzle schema; it reads and writes them through `pg`.                                                                                                                       |
| **Web Crypto**           | Encrypting database credentials at rest with AES-GCM, under a key from `PG_SELECT1_SECRET_KEY`, and deriving `select1_query`'s password from it. The user mappings postgres_fdw needs, in `pg_select1_fdw`, are the credentials' only plain copy.                                                                                                                                                                             |

## Frontend

The web app is a single-page app:

| Tool                                                       | Used for                                                                                                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **React 19**                                               | UI.                                                                                                                                      |
| **Vite 8**                                                 | Dev server and build, with `@vitejs/plugin-react` and `@tailwindcss/vite`.                                                               |
| **Tailwind CSS v4**                                        | Styling, themed in `src/index.css`, light and dark, picked in `src/lib/theme.ts`.                                                        |
| **shadcn/ui**                                              | Components, copied into `components/ui/` and kept close to stock, on **Radix UI** primitives.                                            |
| **CodeMirror 6** + `@codemirror/lang-sql`                  | The SQL editor, with autocomplete fed by the database's schema.                                                                          |
| **TanStack Table** + **TanStack Virtual**                  | Result grids and table browsing, virtualized so large results scroll smoothly.                                                           |
| **Recharts**, through shadcn/ui's `chart`                  | Charting a result, as bars, a line, an area or a pie, in the theme's colors (a pie's slices in greys). Nothing grows in; charts fade in. |
| **cmdk**                                                   | The command palette and searchable pickers (tables, databases, saved queries).                                                           |
| **lucide-react**                                           | Icons.                                                                                                                                   |
| **Fontsource**                                             | Self-hosted Geist and Geist Mono, so nothing loads from Google.                                                                          |
| **class-variance-authority**, **clsx**, **tailwind-merge** | Component variants and `cn()`.                                                                                                           |
| A small History API router                                 | `src/router.tsx`, with the database, table and filters in the URL. No routing library.                                                   |

The web app is served by the API on the same origin, so there's no CORS and sign-in is a session cookie.

### Colors

Black, white and greys, with a chartreuse yellow for small marks and green for things that are fine. The theme is shadcn/ui's neutral one, as CSS variables in `apps/web/src/index.css`, light and dark.

| Color                      | Light                                   | Dark                                     | Used for                                                                                                                                                                                                             |
| -------------------------- | --------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Background                 | `#ffffff`                               | `#0a0a0a` (`oklch(0.145 0 0)`)           | The page.                                                                                                                                                                                                            |
| Foreground                 | `#0a0a0a` (`oklch(0.145 0 0)`)          | `#fafafa` (`oklch(0.985 0 0)`)           | Text.                                                                                                                                                                                                                |
| Primary                    | `#171717` (`oklch(0.205 0 0)`)          | `#e5e5e5` (`oklch(0.922 0 0)`)           | Main buttons.                                                                                                                                                                                                        |
| Muted, secondary, accent   | `#f5f5f5` (`oklch(0.97 0 0)`)           | `#262626` (`oklch(0.269 0 0)`)           | Quiet backgrounds, hovered items.                                                                                                                                                                                    |
| Muted foreground           | `#737373` (`oklch(0.556 0 0)`)          | `#a1a1a1` (`oklch(0.708 0 0)`)           | Secondary text.                                                                                                                                                                                                      |
| Border, input              | `#e5e5e5` (`oklch(0.922 0 0)`)          | white at 10% / 15%                       | Lines and fields.                                                                                                                                                                                                    |
| Slate grey                 | `#5c5f66`                               | `#5c5f66`                                | The `pg_` of the `pg_select1` wordmark.                                                                                                                                                                              |
| **Highlight** (chartreuse) | `#e8f04a`                               | `#e8f04a`                                | Small marks only: the current page, dots, step numbers, pills (like the bell's count of new activity), the bracket matching the one at the SQL editor's cursor. Always black text on it, never yellow text on white. |
| **Success** (green)        | `#16a34a` (`oklch(0.627 0.17 149.214)`) | `#22c55e` (`oklch(0.723 0.192 149.579)`) | Things that are fine: an alert that's ok or resolved, a database that works. In the SQL editor, values: strings and numbers.                                                                                         |
| Destructive (red)          | `oklch(0.577 0.245 27.325)`             | `oklch(0.704 0.191 22.216)`              | Errors, a triggered alert, deleting, and the line on the activity page under what's new since someone last looked.                                                                                                   |

No other accents: no blue links, no gold. The one exception is a user's avatar, their initial in black on a gradient of two light hues picked from a hash of their id (`apps/web/src/lib/avatar.ts`), so people can be told apart at a glance. shadcn's `accent` is the grey of hovered items, not a brand color. The SQL editor highlights with these too: keywords bold, types, punctuation and comments (slanted) in muted grey, and what Postgres can't read in red.

### Motion

Nothing in the UI appears or changes at once: it fades in, quickly and without moving, and nothing fades out. These pieces do it, and new UI reuses them rather than adding its own:

| What changes                                                                                                   | How                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page, going to another path                                                                                | `<main>` in `App.tsx` is keyed by the path, with `animate-fade-in`, so each page fades in as it opens while the header stays put. The old page goes at once.                                                                                                        |
| Something that pops up within a page: a message, a test result                                                 | `animate-fade-in`, from `index.css`: opacity only, 0.25s, ease-out. No transform, which would make content at a fractional x shift by a pixel as it ends. Not on what loads with the page, like its list: it already fades in with the page, and twice is too much. |
| A dialog, menu, select or popover opening and closing                                                          | shadcn/ui's own `animate-in` / `animate-out` classes, from tw-animate-css. Keep them when adding a component.                                                                                                                                                       |
| Focus sent somewhere to draw the eye, like the SQL editor once a clause copied from a result is ready to paste | `animate-glow`, from `index.css`: a glow in the highlight that pulses once around the box's border, then settles into the focus ring. Taken off on `animationend`, so it can play again.                                                                            |
| A hover, focus or current state (a nav link, a button, a row)                                                  | `transition-colors`, or shadcn's `transition-[...]` on its components.                                                                                                                                                                                              |

With `prefers-reduced-motion`, `index.css` turns `animate-fade-in` and `animate-glow` off. Go to another page with `navigate()` from `src/router.tsx`, never `window.location`, which reloads the app. Don't add an animation library or view transitions.

## Code quality

| Tool                     | Command                           | What it does                                                                                                                   |
| ------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **TypeScript** (`tsc`)   | `bun run typecheck`               | Type-checks every workspace, tests and stories included.                                                                       |
| **oxlint**               | `bun run lint` / `lint:fix`       | Linting (`.oxlintrc.json`): typescript-eslint's strict and stylistic type-checked rules, React hooks, jsx-a11y, import cycles. |
| **oxlint-tsgolint**      | (part of `lint`)                  | Runs oxlint's type-aware rules on the TypeScript Go compiler.                                                                  |
| **oxfmt**                | `bun run format` / `format:check` | Formatting (`.oxfmtrc.json`): 100 columns, sorted imports, sorted Tailwind classes.                                            |
| All of the above + tests | `bun run check`                   | What CI and `create-pr` run before a PR is merged.                                                                             |

Conventions on top: a `/** */` doc comment on every export, lint rules disabled only line by line with a reason, and migrations named for what they change, e.g. `add_alert_channels`.

## Tests

| Tool                                 | Used for                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Bun's test runner**                | Every workspace's tests, `*.test.ts(x)` next to the code.                                                                                                                                                          |
| **Testcontainers**                   | Throwaway Postgres containers per backend test run: one as pg_select1's database, and seeded ones as target databases, reached on their mapped ports directly and through a shared Docker network by postgres_fdw. |
| **MSW** (Mock Service Worker)        | Intercepting all outgoing HTTP in tests and Storybook (Slack, webhooks); an unhandled request fails the test.                                                                                                      |
| Fakes in `apps/*/test/`              | A clock for driving alert schedules.                                                                                                                                                                               |
| **Testing Library** + **user-event** | Rendering the whole web app at a path and using it by role and label.                                                                                                                                              |
| **happy-dom**                        | The DOM for the web app's tests.                                                                                                                                                                                   |

Backend tests are integration tests over HTTP (`request()` from `test/api.ts`), against real Postgres for both kinds of database; the web app's logic without React has plain unit tests.

## Storybook

- **Storybook 10** (`apps/web/.storybook/`): the web app's components and pages, in CSF Next, on the app's own Vite config. Addons: docs, a11y, themes (light and dark), and `msw-storybook-addon`, so it reuses the tests' API fixtures and needs no API. `bun run build:storybook` makes a static build in `apps/web/storybook-static`.

## Local development

- **Docker** and **Docker Compose** (`compose.yaml`, `Dockerfile.dev`): `bun run up` starts pg_select1's Postgres and a sample target Postgres seeded with demo data, runs migrations, then the API, web app and Storybook with hot reload through `docker compose up --watch`, which stops them all on Ctrl+C.
- The sample target is a database at `localhost:5441` from the API, and at `sample:5432` from pg_select1's database, since postgres_fdw connects from inside the `db` container.
- A **Claude Code `Stop` hook** (`.claude/settings.json`) applies new migrations to the stack's database after each reply.

| Service                 | Port |
| ----------------------- | ---- |
| pg_select1's Postgres   | 5440 |
| Sample target Postgres  | 5441 |
| API (and built web app) | 3100 |
| Web (Vite dev server)   | 5190 |
| Storybook               | 6026 |

## Distribution

pg_select1 isn't a hosted service: people run it. Releases come from GitHub Actions on a version tag:

| Artifact               | What                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Docker image           | `ghcr.io/<org>/pg_select1`, from `apps/backend/Dockerfile` (`oven/bun` slim) with the web app built in. Runs migrations on start; health check on `/health`. |
| Executables            | `bun build --compile` for macOS and Linux (arm64 and x64), attached to the GitHub release.                                                                   |
| `compose.yaml` example | pg_select1 plus its Postgres, in the README, for running it on a server.                                                                                     |

Settings come from environment variables (`DATABASE_URL`, `PG_SELECT1_SECRET_KEY`, `PG_SELECT1_URL`, `PG_SELECT1_AUTH`...), read and validated by one Zod schema at start-up. `PG_SELECT1_URL` is the address people open pg_select1 at, for invite links and Better Auth's origin check: sign-in only works from it, so it's required in production (the Docker image fails to start without it). Elsewhere it defaults to `http://localhost:<PORT>`, with `http://127.0.0.1:<PORT>` trusted too. In production, `PG_SELECT1_SECRET_KEY` can't be the example key `compose.yaml` sets. `PG_SELECT1_TRUSTED_PROXIES` lists the reverse proxies whose `X-Forwarded-For` is believed (`ip.ts`), for Better Auth's sign-in rate limit, which is on everywhere but in tests, and the address a session is saved with: unset, loopback and private addresses; empty, none.

Every answer has Hono's secure headers (no framing, `nosniff`, no Referer, HSTS over HTTPS), and the web app's files a Content-Security-Policy that runs only pg_select1's own scripts, `index.html`'s inline one by its hash (`web.ts`). A change to the API (anything but `GET`, `HEAD`, `OPTIONS`) sent with an `Origin` other than `PG_SELECT1_URL`'s is refused with a 403, against request forgery; one with none, as from an MCP client, goes through.

## Third-party services

None are required: pg_select1 runs with only Postgres. postgres_fdw, for fdw queries, ships with Postgres.

| Service            | Used for                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------ |
| **Slack**          | Alert notifications, through incoming webhooks.                                            |
| **Webhooks**       | Alert notifications to anything else (PagerDuty, Opsgenie, Discord, your own endpoint).    |
| **OIDC providers** | Optional single sign-on (Google, GitHub, Okta...), through Better Auth.                    |
| **GitHub**         | The repo, issues, pull requests, Actions and the container registry, through the `gh` CLI. |

## Approaches

- **Modular monolith**: one API, one database and one Drizzle schema, with the code split into modules by product area, each with its own endpoints and jobs.
- **One process, one origin**: the API serves the web app's build, so running pg_select1 means running one thing, in a container or as a binary.
- **Shared API schemas**: Zod schemas in `packages/shared` validate requests on the API and type responses in the web app.
- **Jobs in Postgres**: pg-boss keeps jobs and schedules in pg_select1's database, so there's no Redis or queue service. Handlers are safe to run twice.
- **One database direct, fdw on all of them**: the fdw flag picks the path, never the SQL. Without it, a query runs directly on the database picked, a plain proxy. With it, it runs in `pg_select1_fdw` on foreign tables written `<database>__<schema>.<table>`. Where the server has no postgres_fdw, only the second is off.
- **Safe by default on target databases**: every database is read-only unless marked otherwise. Queries run in `READ ONLY` transactions with a `statement_timeout`, which is what stops a long one, and a row cap, on both paths. Across databases they also run as `select1_query`, which can't read pg_select1's own tables, on foreign servers that aren't `updatable` unless the database is writable.
- **Never Drizzle on target databases**: they're arbitrary schemas, so the `database`, `explore` and `alert` modules use `pg` and SQL against the target's `pg_catalog`, its tables, and the foreign tables that stand for them in `pg_select1_fdw`, which Drizzle never touches.
- **Credentials encrypted at rest**: passwords and connection strings are encrypted in pg_select1's tables, decrypted only in the API's memory to open a pool, never logged and never sent back to the browser. Their only plain copy is each database's postgres_fdw user mapping in `pg_select1_fdw`, which `select1_query` can't read.
- **Alerts notify on change, not on every run**: an alert notifies when it goes from ok to triggered and again when it resolves, so a broken table doesn't page you every minute.
- **Append-only history**: alert runs and notification deliveries are only ever added.
- **Polling, not push**: the web app polls for running queries and alert state; there are no WebSockets.
- **Integration tests over mocks of our own code**: backend tests hit real Postgres over HTTP; only external services are faked.
- **Permissive dependencies only**: pg_select1 is Apache 2.0, so every dependency is MIT, BSD, ISC or Apache.
- **Design in code**: UI is prototyped in the app or standalone HTML, with Storybook for components; no Figma.
- **AI agents**: `AGENTS.md` (imported by `CLAUDE.md`) holds the rules; `.agents/` holds the `create-pr` skill and the `code-reviewer` subagent.

## Editors and docs

- **Zed** for editing and previewing these docs' Mermaid diagrams; any editor with a TypeScript language server works.
- **Mermaid** for diagrams in `docs/`, also drawn by GitHub and [mermaid.live](https://mermaid.live).
