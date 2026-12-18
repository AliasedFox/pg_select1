# pg_select1

PostgreSQL explorer & real-time alerting system.

pg_select1 is an open-source tool for looking at the data in your PostgreSQL
databases — the same way, whether it's your local database while you develop or
your production database when you need to know what's really going on. On top of
exploring, it lets you define **alerts**: SQL-backed conditions that notify you
when your data does something it shouldn't.

It's Postgres all the way down. A query on one database runs directly on it, and
one query can join tables from several databases, through
[postgres_fdw](https://www.postgresql.org/docs/current/postgres-fdw.html) in
pg_select1's own Postgres database.

Think of it as a cross between [pgweb](https://github.com/sosedoff/pgweb)
(a lightweight database browser) and [Redash](https://github.com/getredash/redash)
/ [Metabase](https://github.com/metabase/metabase) (saved queries and alerts),
built to be equally at home on a laptop and on a server.

> **Status:** early development. Nothing here is stable yet.

## Why

During development you want a fast, no-ceremony way to poke at tables, run a
query, and check what your code just wrote. In production you want the same
thing, plus guardrails, plus a way to be told when something goes wrong —
without wiring up a full BI stack. pg_select1 aims to be one tool for both.

## Features

### Explore (local & production)

- Connect to one or more PostgreSQL databases
- Browse schemas, tables, columns, indexes, and constraints
- Run ad-hoc SQL with a proper editor and inspect results
- Query across databases: add a second database to a query, and
  `select ... from orders join crm.customers ...` just works
- Save, name, and re-run queries
- Read-only mode and safe defaults for production databases

### Alerts (mostly production)

- Define an alert as a SQL query plus a condition
  (e.g. "row count > 0", "value above threshold", "result changed")
- Alert on one database, or on how several disagree (paid orders in one with no
  invoice in another)
- Run alerts on a schedule
- Get notified when an alert triggers, and again when it resolves
- Notification channels: Slack and webhooks

## How it works

pg_select1 keeps its users, databases, saved queries and alerts in a Postgres
database of its own. Every query names the databases it reads:

- **One database**: pg_select1 runs the query directly on that database, so
  the SQL you'd write against the database itself works as it is.
- **Two or more**: the query runs in pg_select1's database, where the
  [postgres_fdw](https://www.postgresql.org/docs/current/postgres-fdw.html)
  extension makes each database's tables foreign tables in a schema named
  after it. Each database filters its own rows, and pg_select1's database
  joins them.

postgres_fdw is optional. Most Postgres hosts have it. Where pg_select1's
database doesn't (Render's managed Postgres, Heroku's Essential plans), queries
across databases are off and everything else works.

Queries are read-only unless a database is marked writable, with a timeout and
a row cap. [docs/queries.md](docs/queries.md) has the details.

## Use cases

- **Local development** — check what a migration did, inspect rows your feature
  just created, debug a query before putting it in code.
- **Production inspection** — answer "what does this record actually look
  like?" without handing out psql access.
- **Data monitoring** — get pinged when failed payments spike, a queue table
  stops draining, orphaned rows appear, or a nightly job didn't write anything.

## Tech stack

- TypeScript
- [Bun](https://bun.sh) / Node.js
- React
- [Drizzle ORM](https://orm.drizzle.team)
- PostgreSQL 15 or later, and postgres_fdw for queries across databases

## Getting started

There's nothing to use yet beyond signing in and managing users and databases,
but the project runs. You need [Bun](https://bun.sh) 1.3 or later and Docker.

```sh
bun install
bun run up       # Postgres, migrations, API, web app, Storybook and pgweb, with hot reload
bun run user:add you@example.com --admin   # in another terminal: the first admin
```

Nobody can sign up: admins invite people from the Users page, and `user add`
makes the first admin. Either way you get a link to set a password with, valid
for 7 days; pg_select1 doesn't send email, so you pass it on yourself. On a
server, run the same command in pg_select1's container
(`docker exec <container> pg_select1 user add you@example.com --admin`) or with
the executable (`pg_select1 user add ...`).

On a server, set `PG_SELECT1_URL` to the address people open pg_select1 at,
e.g. `https://pg_select1.example.com`: sign-in only works from that address,
and links point there. The Docker image won't start without it; the executable
falls back to `http://localhost:3100`, which only works on your own machine.
Set `PG_SELECT1_SECRET_KEY` to a key of your own (`openssl rand -base64 32`): in
production pg_select1 refuses the example one. Behind a reverse proxy that isn't
on a loopback or private address, list it in `PG_SELECT1_TRUSTED_PROXIES`
(addresses or CIDR ranges, separated by commas), so sign-in's rate limit counts
each person rather than the proxy. If people reach pg_select1 directly, with no
proxy, from a private network (a LAN, or a port Docker Desktop forwards), set it
empty: by default, a private address is taken for a proxy, whose
`X-Forwarded-For` is believed.

Then open:

| What                  | URL                                                      |
| --------------------- | -------------------------------------------------------- |
| Web app               | http://localhost:5190                                    |
| API health check      | http://localhost:3100/health                             |
| Storybook             | http://localhost:6026                                    |
| pgweb (temporary)     | http://localhost:8091                                    |
| pg_select1's Postgres | `postgresql://select1:select1@localhost:5440/pg_select1` |

The role is `select1`, not `pg_select1`, because Postgres reserves role names
starting with `pg_`. pgweb browses pg_select1's own database until pg_select1
can do it itself, then it goes. `bun run check` runs the typecheck, linter,
format check and tests.

## Use it from an AI client (MCP)

pg_select1 is an [MCP](https://modelcontextprotocol.io) server at `/api/mcp`,
so Claude Code, Cursor and other MCP clients can use it as you. Its tools see
what you see in the web app, and change only what you could change there:
`list_databases`; `list_schemas`, `list_tables`, `describe_table` and
`check_fdw`, to write SQL on what's there; `list_dashboards`, `get_dashboard`,
`create_dashboard`, `update_dashboard` and `delete_dashboard`;
`list_folders`, `create_folder`, `update_folder` and `delete_folder`, to sort
queries, dashboards and alerts into folders, which the tools that list, make and
change them name; and `list_saved_queries`, `get_saved_query`,
`create_saved_query` and `update_saved_query`, which save queries as private
ones, for you to share from the web app, and `run_saved_query`, which runs
one, read-only, to check it. There's no tool to run SQL that isn't saved.

It signs in with your session: copy the `better-auth.session_token` cookie's
value from your browser's dev tools while you're signed in to pg_select1, then
add the server. For Claude Code:

```sh
claude mcp add --transport http pg_select1 http://localhost:3100/api/mcp \
  --header "Cookie: better-auth.session_token=<value>"
```

On a server over HTTPS, use its address, and the cookie is named
`__Secure-better-auth.session_token`. Give each pg_select1 you add a name of
its own, e.g. `select1-test`, with `--scope user` to have it in every project.
The cookie works until you sign out, reset your password or don't use
pg_select1 for 7 days; then copy it again. It's as good as your password, so
keep it out of files you commit.

## Privacy and security

pg_select1 sends nothing to its makers: no telemetry, analytics or update checks.
It sets one cookie, the session's, so it needs no cookie banner.
[docs/privacy.md](docs/privacy.md) lists what it keeps about the people who use
it and where it connects, for whoever runs it to cover in their own GDPR records.
Report security problems privately, as [SECURITY.md](SECURITY.md) says.

## Contributing

Contributions, ideas, and bug reports are welcome — open an issue or a pull
request.

## License

pg_select1 is open source under the [Apache License 2.0](LICENSE), and comes
with no warranty: you're responsible for how you run it and what you connect it
to. [NOTICE](NOTICE) lists what it bundles under other licenses.
