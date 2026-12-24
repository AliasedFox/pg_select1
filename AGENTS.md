# AGENTS.md

Instructions for AI coding agents in this repo. `CLAUDE.md` only imports this file.

## Product rules

pg_select1 is an open-source explorer and alerting tool for PostgreSQL databases that people run themselves, on a laptop against their local database or on a server against production.

- **Postgres only.** pg_select1 explores and alerts on PostgreSQL databases and nothing else. Don't add support for another database.
- **One database direct, fdw on all of them.** pg_select1's own database holds its users, databases, saved queries and alerts, and Drizzle's schema owns its `public` schema. Target databases are the ones people explore and alert on. A query runs directly on the database picked, with `pg`, unless its **fdw** flag is set: then it runs on every database at once, in the `pg_select1_fdw` database as `select1_query`, on postgres_fdw foreign tables written `<database>__<schema>.<table>`. Never put foreign tables in pg_select1's own database. Never use Drizzle on a target, and never migrate one. `docs/queries.md` has the design.
- **Safe by default on target databases.** Databases are read-only unless explicitly marked writable. On both paths, queries run in `READ ONLY` transactions with a `statement_timeout`, which is what stops a long one, and a row cap. Across databases they also run as the `select1_query` role, which can't read pg_select1's own tables. Don't add a way around these unless asked.
- **Credentials stay secret.** Database passwords and connection strings are encrypted at rest in pg_select1's tables, decrypted only in the API's memory to open a database's pool, never logged, and never sent back to the browser. The only plain copy is a database's postgres_fdw user mapping in `pg_select1_fdw`: never grant `select1_query` `USAGE` on a foreign server, which would let it read it.
- **Alerts notify on change.** An alert notifies when it goes from ok to triggered and again when it resolves, not on every run. Channels are Slack and webhooks; there's no email.
- **Self-hosted, nothing else required.** pg_select1 runs with only Postgres. postgres_fdw is optional: where pg_select1's server has it, fdw queries work, and where it doesn't (Render's managed Postgres, Heroku's Essential plans), everything else still does. Don't add a dependency on a third-party service, another extension or a separate process (Redis, a queue) unless asked.
- **Named pg_select1.** The product, its database, packages (`@pg_select1/*`), image, executable and settings (`PG_SELECT1_*`) are `pg_select1`. Postgres reserves role and schema names that start with `pg_`, so the roles are `select1` and `select1_query`.
- **Apache 2.0.** Only add dependencies under permissive licenses (MIT, BSD, ISC, Apache), and fonts under the SIL Open Font License. List what the app bundles under a license other than Apache in `NOTICE`.
- **Nothing sent home, no cookie banner.** pg_select1 sends nothing to its makers or any third party (no telemetry, analytics, update checks or CDNs; Better Auth's telemetry is off), sets only the session cookie, and keeps only settings in localStorage, so it needs no consent banner under GDPR and ePrivacy. Keep it that way unless asked, and update `docs/privacy.md` when what pg_select1 keeps about people, or where it connects, changes.

## Stack

TypeScript on Bun, as runtime and package manager: `bun install`, `bun add`, `bun run`, never npm, yarn or pnpm; commit `bun.lock`.

- Frontend: React with Vite, Tailwind CSS v4 and shadcn/ui, CodeMirror for the SQL editor, TanStack Table and Virtual for results
- Backend: Hono, Zod, Drizzle ORM 1.0 (release candidate for now) on PostgreSQL, `pg` for target databases, postgres_fdw (optional) for fdw queries across them, pg-boss for background jobs, Better Auth for sign-in
- Shipping: one process serves the API and the web app, as a Docker image and as `bun build --compile` executables

`docs/stack.md` has the full list and where each lives.

## Commands

Run from the repo root unless noted.

| Command                | What it does                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `bun run up`           | The local stack in Docker with hot reload: Postgres, migrations, API, web, Storybook     |
| `bun run down`         | Stops it                                                                                 |
| `bun run dev`          | API and web dev server without Docker (needs `apps/backend/.env` and a Postgres)         |
| `bun run check`        | Typecheck, lint, format check and tests, each one's output prefixed with its name        |
| `bun run lint:fix`     | oxlint, type-aware, fixing what it can                                                   |
| `bun run format`       | oxfmt over everything                                                                    |
| `bun run build`        | Builds the web app into `apps/web/dist`                                                  |
| `bun run build:binary` | Builds the web app, then `apps/backend/dist/pg_select1`, one executable with it embedded |

In `apps/backend`: `bun run db:generate <name>`, `bun run db:migrate` (Drizzle, see below). In `apps/web`: `bun run storybook`.

Ports: pg_select1's Postgres 5440, API 3100, web 5190, Storybook 6026.

- Run drizzle-kit with `bun --bun drizzle-kit ...` (`db:generate` does), so it loads the TypeScript schema with Bun.
- Backend tests start their own Postgres with Testcontainers (`apps/backend/test/setup.ts`), so Docker must be running. Tests of fdw queries put the target databases on a Docker network shared with pg_select1's, since postgres_fdw connects from inside its container. Drive the API through `request()` from `test/api.ts`.
- Web tests render the whole app with `renderApp(path)` from `apps/web/test/render.tsx`, against the fake API in `test/fixtures.ts`, which Storybook uses too. Override a route with `server.use()` in a test and `msw.use()` in a story's `beforeEach`.
- To see a component or page in a browser, open its story in Storybook: `http://localhost:6026/?path=/story/<id>`, e.g. `explore-explorepage--one-database`. It runs on the fake API, so there's no signing in, and its toolbar switches the theme and the platform (⌘ on a Mac, Ctrl on Windows). Don't open a story's `iframe.html` by itself or go through the app for this; add a story when there's none for what you need to see.

## Code comments

- **Every exported function, React components included, has a `/** */` doc comment.** It starts with a sentence on what the function does or answers, not its name again; then, when there's more to say, its side effects, its limits and why it works as it does. Other exports take one in the same form whenever they need explaining.
- **Tags only where they say what the types don't:** `@throws`, `{@link name}`, `@deprecated`, and `@param` for a parameter its name and type don't explain. Never `@param` or `@returns` just to fill them in.
- What a module keeps to itself gets a short `//` comment, or none when it's obvious, and so do lines within a function, on why they do what they do.
- Disable a lint rule only on one line, with a reason: `// oxlint-disable-next-line <rule> -- <why>`, between the doc comment and the declaration. Tests, stories and shadcn/ui's components (`components/ui/`) don't need doc comments.

## Database

- Drizzle ORM and drizzle-kit 1.0, on their release candidate until 1.0.0 is out. 1.0 changed a lot from 0.x: check its docs (https://orm.drizzle.team, the v1 pages) rather than going by 0.x habits. Relational queries are v2 (`defineRelations`, `where` as an object), and migrations are folders without a `meta/_journal.json`.
- One schema for the whole backend: `apps/backend/src/schema.ts`, its tables (`snakeCase.table`, so a field `ownerId` is the column `owner_id`) and their `relations`. Not one file per module. Every table is in the `public` Postgres schema. Enums are text columns with a check, not Postgres enums.
- Query with `db` from `src/db.ts`, which Better Auth uses too, through its Drizzle adapter: `db.query.<table>.findFirst`/`findMany` to read, with `columns` and `with`, and `db.insert`/`update`/`delete` with `eq` and friends to write. Ids and `createdAt`/`updatedAt` are set by the schema (`$defaultFn`, `$onUpdate`), not the database. An update whose fields may all be `undefined` sets `updatedAt` itself, since Drizzle refuses an empty `set`.
- The other schemas in pg_select1's database aren't Drizzle's. pg-boss keeps `pgboss`, and drizzle-orm's migrator keeps `drizzle`; never put them in the schema. fdw queries' foreign tables live in the separate `pg_select1_fdw` database, which is made with postgres_fdw in it beside pg_select1's database by whatever makes that one (`compose.yaml` locally), not by a migration, because it's optional and some hosts don't have it. `src/fdw.ts` only checks it's there.
- After changing it, run `bun run db:generate <name>` to write the migration into `apps/backend/migrations/` (its `migration.sql` and drizzle-kit's `snapshot.json`; commit both), then `bun run db:migrate` to apply it, which needs only `DATABASE_URL`. `pg_select1 serve` also applies new migrations as it starts, so `bun run up` does, but the API's watcher doesn't restart for a new migration: with the stack up, apply it with `docker compose exec api bun run db:migrate`. Name migrations for what they change, e.g. `add_alert_channels`. Read the SQL drizzle-kit wrote, and add to it what it can't (copying data, say). Never edit a migration once it's been applied anywhere or format the migrations: their SQL is hashed.
- Migrations are applied by `src/migrate.ts`, never by `drizzle-kit migrate` or `push`: it holds a lock so only one process migrates, and hands drizzle-orm's migrator the migrations, read from the folder or from the executable they're embedded in, which its folder-only `node-postgres/migrator` can't.

## Colors

- Black, white and greys (shadcn/ui's neutral theme, in `apps/web/src/index.css`, light and dark), plus the slate grey `#5c5f66`.
- A touch of chartreuse yellow `#e8f04a`, as `highlight`, for small marks only (the current page, dots, step numbers, pills). Always black text on yellow, never yellow text on white.
- Green (`success`) for what's fine, like an alert that's ok or resolved; red (`destructive`) for errors, triggered alerts and the line under what's new on the activity page.
- No other accents: no blue links, no gold. The one exception is a user's avatar, on a gradient picked from their id (`lib/avatar.ts`). `docs/stack.md` lists every color.

## Motion

- Every change in the UI is smooth: it fades in, quickly, opacity only, and nothing fades out. Reuse what's there, never an animation library, view transitions or one-off keyframes. `docs/stack.md` has the details.
- Pages fade in by themselves: `<main>` in `App.tsx` is keyed by the path, with `animate-fade-in`. Go to a page with `navigate()` from `src/router.tsx`.
- Something popping up within a page, like a message or a test result: `animate-fade-in`. Not on what loads with the page, like its list, which would then fade twice.
- Focus sent somewhere to draw the eye, like the SQL editor after a clause is copied from a result: `animate-glow`.
- Dialogs, menus and selects: shadcn/ui's own `animate-in` / `animate-out`. Hover, focus and current states: `transition-colors`.

## Releases

- Versions follow semver, tagged `v<version>` on `main`. Until 1.0, a minor version can break things and a patch only fixes them. The version is in the `package.json` of `apps/backend`, `apps/web` and `packages/shared`, always the same in all three; `/health` and the MCP server answer the backend's.
- `CHANGELOG.md` is for the people who run and use pg_select1. A change they'd notice adds a line under `Unreleased`, in plain words, under `Added`, `Changed`, `Fixed`, `Removed` or `Security`, saying so if it breaks something. Refactors, tests and tooling don't.
- To release: set the version in the three `package.json` files and by hand in their entries in `bun.lock` (`bun install` doesn't update it there), move what's under `Unreleased` to a new `## [<version>] - <date>` with its link at the bottom, and update the version in the README's status. Once that's merged, and only when asked, tag it and make the GitHub release from its changelog section.

## Agent skills

Skills live in `.agents/skills/<name>/SKILL.md`, linked from `.claude/skills`, and subagents in `.agents/agents/<name>.md`, linked from `.claude/agents`. `create-pr` formats the code, fixes lint and runs `bun run check` before opening a PR, and, when asked for a review too ("create a PR and review"), has the `code-reviewer` agent review the PR and post its findings on it.
