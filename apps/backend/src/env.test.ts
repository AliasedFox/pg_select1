import { describe, expect, test } from "bun:test";

import { readEnv } from "./env";

const base = {
  DATABASE_URL: "postgresql://select1:select1@localhost:5440/pg_select1",
  PG_SELECT1_SECRET_KEY: "a-secret-key-of-at-least-32-characters",
};

describe("PG_SELECT1_URL", () => {
  test("is required in production", () => {
    expect(() => readEnv({ ...base, NODE_ENV: "production" })).toThrow(
      /required in production[\s\S]*at PG_SELECT1_URL/,
    );
  });

  test("is used as given in production, without a trailing slash", () => {
    const env = readEnv({
      ...base,
      NODE_ENV: "production",
      PG_SELECT1_URL: "https://pg_select1.example.com/",
    });
    expect(env.PG_SELECT1_URL).toBe("https://pg_select1.example.com");
    expect(env.trustedOrigins).toEqual([]);
  });

  test("defaults to localhost elsewhere, trusting 127.0.0.1 too", () => {
    const env = readEnv({ ...base, NODE_ENV: "development", PORT: "4000" });
    expect(env.PG_SELECT1_URL).toBe("http://localhost:4000");
    expect(env.trustedOrigins).toEqual(["http://127.0.0.1:4000"]);
  });
});

describe("PG_SELECT1_SECRET_KEY", () => {
  test("can't be the example key in production", () => {
    expect(() =>
      readEnv({
        ...base,
        NODE_ENV: "production",
        PG_SELECT1_URL: "https://pg_select1.example.com",
        PG_SELECT1_SECRET_KEY: "development-secret-key-not-for-production",
      }),
    ).toThrow(/example key[\s\S]*at PG_SELECT1_SECRET_KEY/);
  });

  test("can be the example key elsewhere", () => {
    const env = readEnv({
      ...base,
      PG_SELECT1_SECRET_KEY: "development-secret-key-not-for-production",
    });
    expect(env.PG_SELECT1_SECRET_KEY).toBe("development-secret-key-not-for-production");
  });
});

describe("PG_SELECT1_TRUSTED_PROXIES", () => {
  test("defaults to loopback and private addresses", () => {
    expect(readEnv(base).trustedProxies).toContain("10.0.0.0/8");
    expect(readEnv(base).trustedProxies).toContain("::1/128");
  });

  test("lists addresses and ranges, separated by commas, or none when empty", () => {
    expect(
      readEnv({ ...base, PG_SELECT1_TRUSTED_PROXIES: "203.0.113.7, 198.51.100.0/24,2001:db8::/32" })
        .trustedProxies,
    ).toEqual(["203.0.113.7", "198.51.100.0/24", "2001:db8::/32"]);
    expect(readEnv({ ...base, PG_SELECT1_TRUSTED_PROXIES: "" }).trustedProxies).toEqual([]);
  });

  test("refuses what isn't an address or a range", () => {
    expect(() =>
      readEnv({ ...base, PG_SELECT1_TRUSTED_PROXIES: "10.0.0.0/8, proxy.local" }),
    ).toThrow(/IP addresses or CIDR ranges[\s\S]*at PG_SELECT1_TRUSTED_PROXIES/);
  });
});
