import { defineConfig } from "drizzle-kit";

// drizzle-kit's settings, for `bun run db:generate <change>`. It writes a migration by comparing
// `src/schema.ts` with the last migration's snapshot, without a database; `pg_select1 migrate`
// (`src/migrate.ts`) applies them, never drizzle-kit.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
});
