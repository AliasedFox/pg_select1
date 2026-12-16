import type { EmbeddedMigrations } from "./migrate";
import type { WebFiles } from "./web";

/** What a compiled executable carries in it: the web app's files and the migrations. */
export interface Embedded {
  web: WebFiles;
  migrations: EmbeddedMigrations;
}

const usage = `Usage: pg_select1 [command]

Commands:
  serve       Bring the database up to date, then serve the API and the web app (the default)
  migrate     Bring the database up to date, then exit
  user add    Add a user, such as the first admin, and print their set-password link

Run \`pg_select1 user --help\` for its options.`;

/**
 * pg_select1's command line, which the executable, the Docker image and `bun src/cli.ts` all
 * start in: with no command it serves, `migrate` only applies migrations, and `user add` adds a
 * user from the shell. Every command but `--help` applies pg_select1's migrations first, so
 * `user add` works on an empty database too.
 *
 * Commands import what they need only once chosen, so `--help` works without any settings.
 *
 * @param embedded what's embedded in a compiled executable; otherwise it's read from disk.
 */
export async function main(args: string[], embedded?: Embedded): Promise<void> {
  const [command, ...rest] = args;
  const migrate = async () => {
    const { migrateDatabase } = await import("./migrate");
    await migrateDatabase(embedded?.migrations);
  };

  if (command === undefined || command === "serve") {
    await migrate();
    const { start } = await import("./api");
    await start(embedded?.web);
    return;
  }
  if (command === "migrate") {
    await migrate();
    return;
  }
  if (command === "user") {
    if (!rest.includes("--help") && !rest.includes("-h")) await migrate();
    const { runUserCommand } = await import("./modules/user/cli");
    // A one-off command: exiting closes pg_select1's database pools with it.
    process.exit(await runUserCommand(rest));
  }
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(usage);
    return;
  }
  console.error(`Unknown command ${command}.\n\n${usage}`);
  process.exit(1);
}

if (import.meta.main) await main(process.argv.slice(2));
