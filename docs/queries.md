# How queries reach your databases

A query runs one of two ways, picked in the explorer's database picker:

- **On one connection** (a database picked): the API runs it directly on the database picked, with `pg`. It's a plain proxy, so SQL written for that database works as it is.
- **On every connection at once** (**Multi-database** picked, at `/explore?multi`): it runs in `pg_select1_fdw`, a database of its own on pg_select1's server, through postgres_fdw. Each table is written `<connection>__<schema>.<table>`, like `shop__public.orders` or `crm__billing.invoices`, so a query can join tables of different databases.

Where postgres_fdw isn't available, fdw queries are off and everything else still works.

> **Status:** built so far, on the direct path: a pool per connection (`apps/backend/src/targets.ts`), and in the `explore` module table browsing, which lists a connection's tables, reads up to 200 rows of one and describes how one is made from the target's `pg_catalog` (its columns, constraints, indexes, triggers, the foreign keys that refer to it, a view's definition and a partitioned table's partitions), and running one SQL statement on one connection from the explorer (picking a table with no SQL written runs `select * from` it), through a cursor, 200 rows at a time. The explorer asks for the next 200 as the person scrolls near the last row, up to 10,000: each page runs the statement again and skips the rows before it through the cursor, with `synchronize_seqscans` off so a big table's scan starts in the same place each time. So a page follows the last one exactly only when the statement has an `ORDER BY` and the data hasn't changed in between. The SQL editor completes each connection's tables, views, materialized views, functions and columns from a catalog the API keeps in memory (`explore/catalog.ts`), read from every connection's `pg_catalog` by a pg-boss job as it starts and as often as the settings say (every 15 minutes unless an admin changes it on the Settings page), and only by it: a connection added or changed since the job last ran completes keywords only until the next run. All three run in a `READ ONLY` transaction with a 30-second `statement_timeout`. A run can't be cancelled: it goes on until it ends or reaches the timeout, and the browser drops the answer to one it no longer wants. Saved queries (the `query` module) keep the connection they run on in `saved_queries.connection_id`, or, with `fdw` set, none, and run on every connection at once (a check constraint keeps the two apart). Deleting a connection leaves its saved queries with none, to run on another. Writes on writable connections aren't built yet.
>
> fdw queries are built too (`apps/backend/src/fdw.ts`, `explore/fdw.ts`), from the explorer, as `POST /api/explore/fdw-query`. With Multi-database picked, the explorer lists every database's tables as `GET /api/explore/fdw` answers them, the ones each fdw query gets, under the database's name, and the databases left out with why (hidden, no password, a password that can't be decrypted, a database that can't be read). The SQL editor completes them as `<connection>__<schema>.<table>`. They're saved like any other query, as multi-database ones, which open on Multi-database and run there, in the explorer and on dashboards. Their SQL names connections in their tables' names, so renaming a connection breaks the saved queries that use it.

```mermaid
flowchart LR
  api["API"]
  subgraph server["pg_select1's Postgres server"]
    meta[("pg_select1<br/>its own tables")]
    fdw[("pg_select1_fdw<br/>foreign tables only")]
  end
  t1[("shop")]
  t2[("crm")]

  api -- "Drizzle, as select1" --> meta
  api -- "one connection: pg" --> t1
  api -- "one connection: pg" --> t2
  api -- "fdw: pg, as select1_query" --> fdw
  fdw -- "postgres_fdw" --> t1
  fdw -- "postgres_fdw" --> t2
```

## One connection: directly on the target

- **Pools**: the API keeps a small `pg` pool for each connection, opened on first use and closed when idle. It decrypts the connection's credentials only to open it, and connects with `application_name = 'pg_select1'`.
- **Each run**: begins a `READ ONLY` transaction, unless the person runs the query as a write on a writable connection and their role allows it. It sets `statement_timeout` with `SET LOCAL`. It runs the SQL as one statement with the extended protocol, so a run can't hold several statements, and reads the rows through a cursor, up to the row cap, with each column's type. Then it rolls back a read and commits a write.
- **No cancel**: a run goes on until it ends or reaches `statement_timeout`, which bounds what it costs.
- **Everything else on a connection** takes this path too. The explorer's schema look-ups query the target's `pg_catalog`. Table browsing, the connection test and alerts on one connection all run directly.

## Every connection: fdw

postgres_fdw sends each part of a query to the database it's about, gets the rows back, and combines them. To do that, Postgres must know each remote table's name and columns before it runs the query, so they're declared in `pg_select1_fdw` as foreign tables: definitions only, with no rows. They're built from the catalog the API already keeps for the SQL editor (`explore/catalog.ts`), so a target's tables aren't read a second time. pg_select1's own database gets none of them.

### Setting up

`pg_select1_fdw` is a prerequisite, like pg_select1's own database: whatever makes that one makes it beside it, owned by pg_select1's role, with postgres_fdw installed in it. The local stack's `compose.yaml` makes both when its volume is empty, and a Render blueprint or Terraform would make both too. So pg_select1's role needs neither `CREATEDB` nor a superuser.

At start-up the API, as `select1`:

1. checks that `pg_select1_fdw` and postgres_fdw in it are there;
2. creates the `select1_query` role, or sets its password, derived from `PG_SELECT1_SECRET_KEY`, which takes `CREATEROLE`;
3. creates the `fdw_text` stand-in type in `pg_select1_fdw` if it isn't there.

If a step fails, fdw queries are off, the log says what's missing, and an fdw query answers it. A failed setup is tried again a minute later, so making what was missing needs no restart.

### Each connection

The first fdw query that uses a connection builds its objects in `pg_select1_fdw`, in one transaction, and so does the first one after its tables or its settings change. Whether its tables changed is told by a SHA-256 of its tables and columns that the catalog keeps, so a catalog read that finds the same tables builds nothing:

| Object         | What                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign server | Named after the connection, at its host and port, or at `fdwHostOverride` and `fdwPortOverride` when they're set, read-only (`updatable` and `truncatable` off).                                                                                                                                                                                           |
| User mapping   | For `select1_query`, with the connection's user and password.                                                                                                                                                                                                                                                                                              |
| Schemas        | `<connection>__<schema>` for each schema in its catalog, `public` included.                                                                                                                                                                                                                                                                                |
| Foreign tables | One for each table, view, materialized view and partitioned table in its catalog, but not its own foreign tables, which would take a second hop. A column of a type `pg_select1_fdw` doesn't have, like the target's own enum, is `fdw_text`, a domain over `text`: it reads as text, and filters on it run in `pg_select1_fdw` rather than on the target. |

Changing, renaming or deleting a connection drops them, after any build of them under way: a build and a drop of one connection take the same lock. Each fdw query also first drops whatever `pg_select1_fdw` has for a name that's no longer a visible connection, as a build that committed just after its connection was deleted would leave.

`fdw_builds`, in pg_select1's own database (the `FdwBuild` model), has a row for each build and drop: the connection, the catalog's hash, when its settings last changed, how many tables it got and when. A connection's latest row decides whether it needs building: it doesn't when that row is a build from the same hash and settings and its server is in `pg_select1_fdw`. The row is written after the build commits, since the two are in different databases, so a build whose row didn't make it is done again by the next query. Rows are kept 90 days. With every lasting thing in pg_select1's database, `pg_select1_fdw` holds only what can be rebuilt, and can be dropped at any time. A connection without a password is left out, since postgres_fdw only connects with one, and so is one whose database can't be read.

### Running

As `select1_query`, in a `READ ONLY` transaction with a 30-second `statement_timeout`, one statement, through a cursor up to the row cap, as on one connection. It reads every visible connection, and only those, for admins too: every fdw query runs as the one `select1_query` role, so what one person's query could read, anyone's could. Any fdw user can also see the visible connections' hosts, ports and database names in `pg_foreign_server`, which Postgres lets every role read; never their passwords.

### Requirements

- **Network**: postgres_fdw connects from pg_select1's database server, not from the API. When that server reaches a target at another address than the API, such as a Docker service name, set the connection's `fdwHostOverride` and `fdwPortOverride` to it. They're empty otherwise.
- **Targets**: the connection's role must log in with a password (`scram-sha-256` or `md5`), because postgres_fdw refuses a non-superuser's mapping when the server doesn't ask for one.

### What an fdw query doesn't get

- **The targets' own functions, procedures, sequences and types.** Built-in functions work, run on whichever side postgres_fdw picks.
- **The targets' plans**: `EXPLAIN` shows `pg_select1_fdw`'s.
- **Session settings on the targets**: postgres_fdw sets each target's session to `search_path = pg_catalog`, UTC and ISO dates.

## Safety

| Rule                    | One connection                                                                                                                        | fdw                                                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read-only by default    | A `READ ONLY` transaction on the target.                                                                                              | The `READ ONLY` transaction, servers with `updatable 'false'`, and `select1_query` has only `SELECT` on the foreign tables.                                                                                                                                                             |
| `statement_timeout`     | Set on the target's session.                                                                                                          | Set in `pg_select1_fdw`'s session. When it fires, postgres_fdw cancels the query on each target.                                                                                                                                                                                        |
| Row cap                 | The cursor stops at the cap.                                                                                                          | The cursor stops at the cap.                                                                                                                                                                                                                                                            |
| Credentials stay secret | Encrypted in the `connections` table (AES-GCM, under `PG_SELECT1_SECRET_KEY`), and decrypted only in the API's memory to open a pool. | The same, plus a plain copy in each user mapping in `pg_select1_fdw`. Superusers and `select1` can read it, and it's in a `pg_dump` of that database. `select1_query` can't, because it never gets `USAGE` on a foreign server. pg_select1's own tables aren't in that database at all. |

Whatever the path, give each connection a target role with only the privileges it needs.

## Tests

Backend tests start pg_select1's database and the target databases as Testcontainers. The direct path reaches a target on its mapped port. fdw queries reach it through its alias on a Docker network shared with pg_select1's database server, which is the connection's `fdwHostOverride` and `fdwPortOverride`.
