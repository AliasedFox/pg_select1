import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  pbkdf2Sync,
  randomBytes,
} from "node:crypto";

import { readEnv } from "./env";

// Its own key, derived from PG_SELECT1_SECRET_KEY, so the one Better Auth signs with never
// encrypts anything too. Its label is from when databases were called connections: changing it
// would make every saved password unreadable.
const key = Buffer.from(
  hkdfSync("sha256", readEnv().PG_SELECT1_SECRET_KEY, "", "pg_select1 connection secrets", 32),
);

// The format's version comes first, so another cipher or key can be told apart later.
const VERSION = "v1";

/**
 * Encrypts a database's password for its row, with AES-256-GCM under a key derived from
 * `PG_SELECT1_SECRET_KEY` and a new random IV each time, so the same password never encrypts
 * the same way twice.
 */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), encrypted]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/**
 * Decrypts what {@link encryptSecret} made, in the API's memory only.
 *
 * @throws {Error} when it was encrypted under another `PG_SELECT1_SECRET_KEY`, or changed since.
 */
export function decryptSecret(sealed: string): string {
  const [version, iv, tag, encrypted] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || encrypted === undefined) {
    throw new Error("Not a secret pg_select1 encrypted");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * The password `select1_query` logs in to pg_select1's database with, derived from
 * `PG_SELECT1_SECRET_KEY` so it needs no setting of its own. It's the same on every start, and
 * changes with the key, which the start-up check then sets again.
 */
export function queryRolePassword(): string {
  return Buffer.from(
    hkdfSync(
      "sha256",
      readEnv().PG_SELECT1_SECRET_KEY,
      "",
      "pg_select1 select1_query password",
      32,
    ),
  ).toString("base64url");
}

/**
 * Answers how Postgres keeps `password` with `scram-sha-256`, so `CREATE ROLE` and `ALTER ROLE`
 * can be given that rather than the password itself, which would show in the server's log if the
 * statement failed. `password` must be ASCII: SASLprep, which Postgres applies first, isn't.
 */
export function scramVerifier(password: string): string {
  const iterations = 4096;
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const hmac = (text: string) => createHmac("sha256", salted).update(text).digest();
  const storedKey = createHash("sha256").update(hmac("Client Key")).digest();
  const serverKey = hmac("Server Key");
  const base64 = (bytes: Buffer) => bytes.toString("base64");
  return `SCRAM-SHA-256$${iterations}:${base64(salt)}$${base64(storedKey)}:${base64(serverKey)}`;
}
