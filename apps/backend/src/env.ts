import { z } from "zod";

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });

// The key `compose.yaml` and `.env.example` set, which is public, so anyone could sign sessions
// and decrypt passwords with it.
const EXAMPLE_SECRET_KEY = "development-secret-key-not-for-production";

// Loopback, private and link-local addresses, IPv4 and IPv6: where a reverse proxy on the same
// host, Docker network or cloud network connects from, and no client on the internet does.
const DEFAULT_TRUSTED_PROXIES = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
];

// An address or a range of them, as `PG_SELECT1_TRUSTED_PROXIES` lists each.
const proxy = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()], {
  message: "must list IP addresses or CIDR ranges, separated by commas",
});

const schema = z
  .object({
    DATABASE_URL: databaseUrl,
    PORT: z.coerce.number().int().min(0).max(65_535).default(3100),
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    // Where the web app's build is; it's served only when there is one.
    PG_SELECT1_WEB_DIR: z.string().optional(),
    // Signs sessions and tokens, and encrypts database passwords. Changing it signs everyone out
    // and makes saved passwords unreadable, so admins enter them again.
    PG_SELECT1_SECRET_KEY: z.string().min(32, "must be at least 32 characters"),
    // The address people open pg_select1 at. Sign-in only works from it, and invite links point
    // at it. Required in production; elsewhere, http://localhost:<PORT>.
    PG_SELECT1_URL: z.url({ protocol: /^https?$/ }).optional(),
    // The reverse proxies in front of pg_select1, whose X-Forwarded-For it believes to tell who
    // sent a request, for Better Auth's rate limit on signing in and the address a session is
    // saved with. Unset, it's loopback and private addresses, where a proxy on the same host or
    // network connects from; empty, it's none, and only the connection's address counts.
    PG_SELECT1_TRUSTED_PROXIES: z
      .string()
      .optional()
      .transform((value) =>
        value === undefined
          ? DEFAULT_TRUSTED_PROXIES
          : value
              .split(",")
              .map((entry) => entry.trim())
              .filter(Boolean),
      )
      .pipe(z.array(proxy)),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.PG_SELECT1_SECRET_KEY === EXAMPLE_SECRET_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["PG_SELECT1_SECRET_KEY"],
        message:
          "is the example key from compose.yaml, which anyone can read: set one of your own, e.g. from `openssl rand -base64 32`",
      });
    }
    // Without it, Better Auth would trust only localhost and refuse every sign-in on a server
    // with "Invalid origin", so fail here instead, saying what to set.
    if (env.NODE_ENV === "production" && env.PG_SELECT1_URL === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["PG_SELECT1_URL"],
        message:
          "required in production: the address people open pg_select1 at, e.g. https://pg_select1.example.com. Sign-in refuses requests from any other address.",
      });
    }
  })
  .transform(({ PG_SELECT1_URL, PG_SELECT1_TRUSTED_PROXIES, ...env }) => ({
    ...env,
    trustedProxies: PG_SELECT1_TRUSTED_PROXIES,
    PG_SELECT1_URL: (PG_SELECT1_URL ?? `http://localhost:${env.PORT}`).replace(/\/+$/, ""),
    // Origins Better Auth trusts besides PG_SELECT1_URL's: with the default, 127.0.0.1 too, since
    // the executable on a laptop is opened at either.
    trustedOrigins: PG_SELECT1_URL === undefined ? [`http://127.0.0.1:${env.PORT}`] : [],
  }));

/** pg_select1's settings, read from environment variables and validated once, at start-up. */
export type Env = z.infer<typeof schema>;

/**
 * Reads pg_select1's settings from the environment.
 *
 * @throws {Error} naming every variable that is missing or invalid, so start-up fails early
 *   rather than on the first request that needs it.
 */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/**
 * Reads only `DATABASE_URL`, for what needs pg_select1's database and no other setting, like
 * applying its migrations.
 *
 * @throws {Error} when it's missing or isn't a `postgres://` URL.
 */
export function readDatabaseUrl(source: Record<string, string | undefined> = process.env): string {
  const result = z.object({ DATABASE_URL: databaseUrl }).safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data.DATABASE_URL;
}
