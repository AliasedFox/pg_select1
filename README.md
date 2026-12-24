# pg_select1

**Explore, chart and watch your PostgreSQL databases from one self-hosted app. Every query is
read-only, one query can join tables from different databases, and all it needs to run is
Postgres.**

Point pg_select1 at the databases you already have, on your laptop or in production. Write SQL
with completion from their real schemas, chart what comes back, put it on a dashboard, and turn
any query into an alert for what should never happen. Your AI client can do it too, over MCP,
without ever seeing a database password.

[Try it](#try-it) · [Take the tour](#a-quick-tour) · [Run it on a server](#run-it-on-a-server) ·
[Connect an AI client](#use-it-from-an-ai-client-mcp)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/explore-chart-dark.png">
  <img alt="The explorer: a saved query's SQL, and its result drawn as an area chart" src="docs/screenshots/explore-chart.png">
</picture>

> **Status:** early and moving fast. The latest version is 0.1.0, the first, and the
> [changelog](CHANGELOG.md) says what's in it. There's no ready-made image or executable yet: build
> it from this repository, and expect things to change. Alerts show in pg_select1 itself for now;
> Slack and webhooks are next.

## Why pg_select1

You want to know what's really in your database. psql is too bare for that, a BI suite is too
heavy, and giving everyone production credentials is out of the question. pg_select1 sits in
between:

- **Joins across databases.** Is every paid order in `shop` invoiced in `billing`? That's one
  `join`, through [postgres_fdw](https://www.postgresql.org/docs/current/postgres-fdw.html), with
  the foreign tables built for you.
- **Alerts that are just queries.** If a query should return nothing, alert when it returns
  something. You see when it starts and when it's over, not every run in between.
- **Safe to point at production.** Every query is one statement in a `READ ONLY` transaction, with
  a 30-second `statement_timeout` and a row cap. People sign in to pg_select1, and never see the
  databases' passwords.
- **Just SQL.** No query language of its own and no semantic layer: the SQL you'd type in psql
  works as it is. pg_select1 does PostgreSQL only, and goes deep on it.
- **Ready for AI clients.** It's an MCP server: Claude Code, Cursor and others can explore your
  schemas, write saved queries, dashboards and alerts, and check them, with your permissions and
  the same read-only limits.
- **Light to run.** One process, as a Docker image or a single executable, and a Postgres database
  for its state: no Redis, no queue, no separate worker.
- **Private.** No telemetry, analytics or update checks, and one cookie, the session's.

## A quick tour

### Explore

Pick a database, and its schemas, tables, views, materialized views and functions are listed
beside a SQL editor that completes their names and columns. Click a table to read it, or open
its structure: columns, constraints, indexes, triggers, the foreign keys that refer to it, a
view's definition, a partitioned table's partitions. Results load as you scroll, up to 10,000
rows, and show as a table, a bar, line, area or pie chart, or one big number.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/explore-table-dark.png">
  <img alt="The explorer: a database's tables on the left, and the rows of one in a grid" src="docs/screenshots/explore-table.png">
</picture>

### Query every database at once

Pick **multi-database**, and the tables of every database made visible to everyone are there, named
`<database>__<schema>.<table>`, ready to join. pg_select1 builds the postgres_fdw foreign tables
for you, from the schemas it already knows, and rebuilds them when those change.

```sql
select o.id, o.total, o.paid_at
from shop__public.orders o
left join billing__public.invoices i on i.order_id = o.id
where o.paid_at < now() - interval '1 hour'
  and i.id is null
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/multi-database-dark.png">
  <img alt="A multi-database query joining orders in shop with invoices in billing" src="docs/screenshots/multi-database.png">
</picture>

### Save, share and chart

Save a query privately or share it with everyone, sort queries, dashboards and alerts into
folders, and find them with search. Every change to a saved query's SQL, name, description or
sharing is kept, so you can see who changed what and restore an older version.

Put saved queries on a **dashboard**, under titles of your own, each shown the way it was saved:
as a table, a chart or a number. A dashboard can run its queries again by itself while it's
open, every 3 minutes to every hour.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img alt="A dashboard with three numbers, an area chart and a bar chart" src="docs/screenshots/dashboard.png">
</picture>

### Alerts

An alert is a saved query run on a schedule, from every 5 minutes to once a day, that triggers
when it returns rows, or when it returns none (say, a nightly job that didn't write anything).
Make one from the query in the explorer, or on the **Alerts** page. pg_select1 records when an
alert triggers, resolves or starts failing, rather than every run, on the **Activity** page, and
the bell counts what's new since you last looked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/alerts-dark.png">
  <img alt="The alerts page: alerts that are ok, triggered and failing, with how often each runs" src="docs/screenshots/alerts.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/activity-dark.png">
  <img alt="The activity page: each time an alert triggered, resolved or failed, with a line under what's new" src="docs/screenshots/activity.png">
</picture>

### For teams

Nobody can sign up: admins invite people, as admins, editors or viewers. Admins manage users and
databases, and decide which databases everyone sees and which only admins do. Editors and admins
share queries, dashboards and alerts with everyone; viewers keep theirs private.

## Try it

You need Docker and [Bun](https://bun.sh) 1.3 or later.

```sh
git clone https://github.com/AliasedFox/pg_select1.git
cd pg_select1
bun run up                                 # Postgres, migrations, API and web app, with hot reload
bun run user:add you@example.com --admin   # in another terminal: your first admin
```

`user:add` prints a link: open it to set your password (pg_select1 doesn't send email, so
invites are links you pass on). Sign in at **http://localhost:5190**, go to
**Admin → Databases**, and paste a connection URL under **Add a database**, which fills in the
form:

- **A database on your machine:** with Docker Desktop, its host is `host.docker.internal`, e.g.
  `postgresql://me:secret@host.docker.internal:5432/myapp?sslmode=disable`.
- **Nothing at hand?** Explore pg_select1's own:
  `postgresql://select1:select1@db:5432/pg_select1?sslmode=disable`.

If `bun run up` says a port is already allocated, pick another for it, e.g.
`WEB_PORT=5191 bun run up`, and sign in there instead. The ports are `WEB_PORT` (5190), `API_PORT`
(3100), `DB_PORT` (5440) and `STORYBOOK_PORT` (6026).

Then open **Explore**. The editor completes a new database's tables and columns once pg_select1
has read its schema, which by default it does every 15 minutes.

A new database is hidden from everyone but admins. Turn on **Visible to everyone** to share it and
to use it in **multi-database** queries, which the local stack comes set up for; its role must log
in with a password. pg_select1's own Postgres is on `localhost:5440`, and `bun run down` stops it
all.

## Run it on a server

pg_select1 needs a PostgreSQL 15 or later database of its own, owned by the role it connects
as, and nothing else: it applies its migrations as it starts. Serve it over HTTPS, behind a
reverse proxy or a load balancer.

Build its image from the repository and run it with its settings in an env file:

```sh
# pg_select1.env
DATABASE_URL=postgresql://select1:<password>@db.internal:5432/pg_select1
PG_SELECT1_SECRET_KEY=<from openssl rand -base64 32, and kept>
PG_SELECT1_URL=https://select1.example.com
```

```sh
docker build -f apps/backend/Dockerfile -t pg_select1 .
docker run -d --name pg_select1 -p 3100:3100 --env-file pg_select1.env pg_select1
docker exec pg_select1 pg_select1 user add you@example.com --admin
```

Or build one executable, with the web app inside, for the platform you name, such as
`bun-linux-x64` or `bun-darwin-arm64`:

```sh
bun install
bun run build:binary bun-linux-x64   # writes apps/backend/dist/pg_select1
```

It takes the same settings, and its commands are `serve`, the default, `migrate` and `user add`.

| Setting                      | What it's for                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | pg_select1's own database. Postgres reserves role names starting with `pg_`, so name its role something like `select1`.                                                                                                                                                                                       |
| `PG_SELECT1_SECRET_KEY`      | Signs sessions and encrypts the databases' passwords: 32 characters or more. Keep it: changing it signs everyone out and makes saved passwords unreadable. The Docker image refuses the example key from `compose.yaml`.                                                                                      |
| `PG_SELECT1_URL`             | The address people open pg_select1 at. Sign-in only works from it, and invite links point to it. The Docker image won't start without it; the executable falls back to `http://localhost:3100`, which only works on your own machine.                                                                         |
| `PORT`                       | Where it listens: 3100 unless set.                                                                                                                                                                                                                                                                            |
| `PG_SELECT1_TRUSTED_PROXIES` | Reverse proxies whose `X-Forwarded-For` it believes, for sign-in's rate limit: addresses or CIDR ranges, separated by commas. Unset, any loopback or private address counts as a proxy; list yours if it's elsewhere. Set it empty if people reach pg_select1 directly from a private network, with no proxy. |

**Queries across databases** need a `pg_select1_fdw` database beside pg_select1's, with
postgres_fdw in it, and a little more for pg_select1's role. Most Postgres hosts allow it; as a
superuser, or your host's admin role:

```sql
CREATE DATABASE pg_select1_fdw OWNER select1;
ALTER ROLE select1 CREATEROLE;  -- to make select1_query, the role these queries run as
\connect pg_select1_fdw
CREATE EXTENSION postgres_fdw;
GRANT USAGE ON FOREIGN DATA WRAPPER postgres_fdw TO select1;
```

postgres_fdw connects from pg_select1's database server, so that server must reach your
databases, and their roles must log in with a password. Where it reaches one at another address
than pg_select1 does, give the database an fdw host override. If a database's SSL mode is
`verify-full`, that server must be PostgreSQL 16 or later. Without postgres_fdw (Render's managed
Postgres, Heroku's Essential plans), multi-database queries are off and everything else works.
[docs/queries.md](docs/queries.md) has the details.

## How it works

```mermaid
flowchart LR
  browser["Browser or MCP client"]
  app["pg_select1<br/>API + web app<br/>one process"]
  meta[("pg_select1's database<br/>users, saved queries,<br/>dashboards, alerts, jobs")]
  fdw[("pg_select1_fdw<br/>foreign tables only")]
  targets[("Your databases<br/>read-only by default")]

  browser --> app
  app --> meta
  app -- "one database: directly" --> targets
  app -- "multi-database: as select1_query" --> fdw
  fdw -- "postgres_fdw" --> targets
```

- **On one database**, a query runs directly on it, from a small connection pool, in a
  `READ ONLY` transaction with a `statement_timeout`, through a cursor that stops at the row cap.
- **On every database at once**, it runs in `pg_select1_fdw` as `select1_query`, a role that
  can't read pg_select1's own tables or the databases' credentials, on foreign tables built
  from each database's schema.
- **Database passwords** are encrypted at rest (AES-GCM) in pg_select1's database, decrypted only
  in the server's memory to connect, and never sent to the browser or logged. With
  multi-database queries on, postgres_fdw keeps a plain copy in `pg_select1_fdw`'s user
  mappings, which `select1_query` can't read.
- **Alerts and housekeeping** run as [pg-boss](https://github.com/timgit/pg-boss) jobs, kept in
  pg_select1's own database.

[docs/queries.md](docs/queries.md) has the design, and [docs/stack.md](docs/stack.md) the stack.

## Use it from an AI client (MCP)

pg_select1 is an [MCP](https://modelcontextprotocol.io) server at `/api/mcp`, so Claude Code,
Cursor and other MCP clients can use it as you. Its tools see what you see in the web app, and
change only what you could change there:

- **Schemas:** `list_databases`, `list_schemas`, `list_tables`, `describe_table`, and
  `check_fdw`, whether multi-database queries work
- **Saved queries:** `list_saved_queries`, `get_saved_query`, `create_saved_query` and
  `update_saved_query`, which save private ones for you to share from the web app, and
  `run_saved_query`, which runs one, read-only, to check it. There's no tool to run SQL that
  isn't saved.
- **Dashboards:** `list_dashboards`, `get_dashboard`, `create_dashboard`, `update_dashboard`,
  `delete_dashboard`
- **Alerts:** `list_alerts`, `get_alert`, `create_alert`, `update_alert`, `delete_alert`, and
  `list_alert_events`, their activity
- **Folders:** `list_folders`, `create_folder`, `update_folder`, `delete_folder`

It signs in with your session: copy the `better-auth.session_token` cookie's value from your
browser's dev tools while you're signed in to pg_select1, then add the server. For Claude Code,
with the local stack:

```sh
claude mcp add --transport http pg_select1 http://localhost:3100/api/mcp \
  --header "Cookie: better-auth.session_token=<value>"
```

On a server over HTTPS, use its address, and the cookie is named
`__Secure-better-auth.session_token`. Give each pg_select1 you add a name of its own, e.g.
`select1-test`, with `--scope user` to have it in every project. The cookie works until you sign
out, change your password or don't use pg_select1 for 7 days; then copy it again. It's as good as
your password, so keep it out of files you commit.

## Privacy and security

pg_select1 sends nothing to its makers or anyone else: no telemetry, analytics, update checks or
CDNs. It sets one cookie, the session's, so it needs no cookie banner.
[docs/privacy.md](docs/privacy.md) lists what it keeps about the people who use it and where it
connects, for whoever runs it to cover in their own GDPR records. Report security problems
privately, as [SECURITY.md](SECURITY.md) says.

## Built with

TypeScript on [Bun](https://bun.sh); [Hono](https://hono.dev), [Drizzle ORM](https://orm.drizzle.team),
[pg-boss](https://github.com/timgit/pg-boss) and [Better Auth](https://www.better-auth.com) on the
server; React, Vite, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com), CodeMirror and TanStack
Table in the browser.

## Contributing

Ideas, bug reports and pull requests are welcome. [AGENTS.md](AGENTS.md) has the repo's
conventions and commands; `bun install`, then `bun run check` runs the typecheck, linter, format
check and tests.

## License

pg_select1 is open source under the [Apache License 2.0](LICENSE), and comes with no warranty:
you're responsible for how you run it and what you connect it to. [NOTICE](NOTICE) lists what it
bundles under other licenses.
