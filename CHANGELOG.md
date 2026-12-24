# Changelog

What changed in each release of pg_select1, for the people who run and use it. The format is
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org): until 1.0, a new minor version (0.2.0) can break
things, and says so here; a patch version (0.1.1) only fixes them.

pg_select1 applies its database migrations as it starts, and they don't go backwards: back up its
database before you update.

## [Unreleased]

## [0.1.0] - 2026-12-24

The first release.

### Added

- **Explorer:** a database's schemas, tables, views, materialized views and functions, a table's
  rows and structure, and a SQL editor that completes names and columns. Results load as you
  scroll, up to 10,000 rows, with filters, grouping and sorting from a column's header.
- **Charts:** any result as a table, a bar, line, area or pie chart, or one big number.
- **Multi-database queries:** one query that joins tables from different databases, through
  postgres_fdw, where pg_select1's Postgres has it.
- **Saved queries:** private or shared with everyone, with a history of every change and a way
  to restore an older version.
- **Dashboards:** saved queries together on a page, which can refresh by itself.
- **Alerts:** a saved query run on a schedule, triggered when it returns rows, or when it returns
  none. The activity page lists when each one triggered, resolved or failed, and the bell counts
  what's new. They show only in pg_select1 for now: there are no Slack or webhook notifications
  yet.
- **Folders and search** for saved queries, dashboards and alerts.
- **Users:** admins, editors and viewers, invited with a link, with no public sign-up. Admins
  choose which databases everyone sees.
- **MCP server:** AI clients can explore schemas and manage saved queries, dashboards, alerts and
  folders, with the permissions of the user they sign in as.
- **Safe on production:** every query runs in a `READ ONLY` transaction, with a 30-second timeout
  and a row cap, and databases' passwords are encrypted at rest.
- **Self-hosting:** one process that needs only PostgreSQL 15 or later, built from the repository
  as a Docker image or a single executable, with no telemetry.

[Unreleased]: https://github.com/AliasedFox/pg_select1/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/AliasedFox/pg_select1/releases/tag/v0.1.0
